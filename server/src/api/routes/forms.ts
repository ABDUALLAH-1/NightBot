import {
  PermissionsBitField,
  SnowflakeUtil,
  type Client,
  type Guild,
  type GuildMember,
  type TextChannel,
} from 'discord.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { allowsSeveral, FormSchema, isBoxQuestion, isChoiceQuestion, type FormValidationRule } from '@nightbot/shared';
import { FormModel, FormResponseModel } from '../../db/models/Community.js';
import { buildNightEmbed } from '../../bot/commands/helpers.js';
import { getGuildConfig } from '../../services/guildConfigCache.js';
import { tr } from '../../i18n/index.js';
import { recordUsageLog } from '../../services/usageLogService.js';
import { actorCan, requireGuildRbac, resolveGuildActor, resolveOptionalAuthUser } from '../middleware/auth.js';
import { createRateLimiter } from '../rateLimit.js';
import { isGuildChannel, isPlainObject, jsonSize, rejectUnsafeRoles } from '../validation.js';
import { scoreFormQuiz, validateFormAnswer } from './portalHelpers.js';

const MAX_ANSWER_CHARS = 4000;
const MAX_ANSWER_ITEMS = 50;
const MAX_ANSWERS_BYTES = 64 * 1024;

interface FormAction {
  type: string;
  channelId?: string;
  message?: string;
  roleIds?: string[];
  roleId?: string; // legacy shape
}

/** What answer checking needs to know about a Forms or Ban Appeal question. */
export interface AnswerableQuestion {
  id: string;
  type: string;
  title: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  validation?: { rule?: FormValidationRule; param?: string; errorMessage?: string };
  options?: string[];
  allowMultiple?: boolean;
  scaleMin?: number;
  scaleMax?: number;
  points?: number;
  correctAnswers?: string[];
}

/** Questions as the public portal may see them: never the quiz answers, points only when allowed. */
export function toPublicQuestions(questions: unknown[], showPointValues: boolean): unknown[] {
  return questions.map((q) => {
    if (!isPlainObject(q)) return q;
    const { correctAnswers, points, ...rest } = q;
    void correctAnswers;
    return showPointValues && points !== undefined ? { ...rest, points } : rest;
  });
}

interface AnswerProblem {
  error: string;
  message: string;
  questionId?: string;
}

const isRealDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  // JavaScript turns February 30 into March 2, so the date has to survive the round trip.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

/** What is wrong with a non-empty answer, or null. */
function answerProblem(q: AnswerableQuestion, values: string[]): Omit<AnswerProblem, 'questionId'> | null {
  const [value = ''] = values;
  if (isChoiceQuestion(q.type)) {
    const known = values.every((v) => q.options?.includes(v));
    return known && (values.length === 1 || allowsSeveral(q))
      ? null
      : { error: 'INVALID_CHOICE', message: `Please pick one of the choices for "${q.title}".` };
  }
  if (q.type === 'linear_scale') {
    const n = Number(value);
    return Number.isInteger(n) && n >= (q.scaleMin ?? 1) && n <= (q.scaleMax ?? 5)
      ? null
      : { error: 'INVALID_CHOICE', message: `Please pick a number on the scale for "${q.title}".` };
  }
  if (q.type === 'date' || q.type === 'time') {
    const valid = q.type === 'date' ? isRealDate(value) : /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (valid) return null;
    return {
      error: 'VALIDATION_FAILED',
      message:
        q.type === 'date'
          ? `Please enter a valid date for "${q.title}".`
          : `Please enter a valid time for "${q.title}".`,
    };
  }
  if (q.minLength && value.trim().length < q.minLength) {
    return { error: 'ANSWER_TOO_SHORT', message: `"${q.title}" needs at least ${q.minLength} characters.` };
  }
  if (q.maxLength && value.length > q.maxLength) {
    return { error: 'ANSWER_TOO_LONG', message: `"${q.title}" can have at most ${q.maxLength} characters.` };
  }
  const { rule = 'none', param, errorMessage } = q.validation ?? {};
  if (!validateFormAnswer(value, rule, param)) {
    return {
      error: 'VALIDATION_FAILED',
      message: errorMessage || `The answer to "${q.title}" is not in the right format.`,
    };
  }
  return null;
}

/** Keeps the answers that belong to the form and checks each one; returns the first problem found. */
export function sanitizeAnswers(
  questions: AnswerableQuestion[],
  raw: unknown
): { answers: Record<string, string | string[]> } | AnswerProblem {
  if (raw !== undefined && !isPlainObject(raw)) {
    return { error: 'INVALID_ANSWERS', message: 'The answers could not be read.' };
  }
  const input = (raw ?? {}) as Record<string, unknown>;
  if (jsonSize(input) > MAX_ANSWERS_BYTES) {
    return { error: 'ANSWERS_TOO_LARGE', message: 'Your answers are too long.' };
  }

  const answers: Record<string, string | string[]> = {};
  for (const q of questions) {
    if (isBoxQuestion(q.type)) continue;
    const given = input[q.id];
    const list = (Array.isArray(given) ? given : given === undefined || given === null ? [] : [given]).map(String);
    const values = list.filter((v) => v.trim());
    if (values.length === 0) {
      if (q.required) {
        return { error: 'REQUIRED_QUESTION_MISSING', message: `Please answer "${q.title}".`, questionId: q.id };
      }
      continue;
    }
    if (values.length > MAX_ANSWER_ITEMS || values.some((v) => v.length > MAX_ANSWER_CHARS)) {
      return { error: 'ANSWER_TOO_LONG', message: `The answer to "${q.title}" is too long.`, questionId: q.id };
    }
    const problem = answerProblem(q, values);
    if (problem) return { ...problem, questionId: q.id };
    answers[q.id] = Array.isArray(given) ? values : values[0]!;
  }
  return { answers };
}

function fillTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (m, key: string) => vars[key] ?? m);
}

/**
 * Runs a form's approval/rejection actions. Role actions never hand out roles with
 * Administrator/Manage Server and never touch roles at or above NightBot's highest role.
 * Returns true when an action already sent the respondent a DM.
 */
async function applyFormActions(params: {
  guild: Guild;
  member: GuildMember | null;
  respondentId: string;
  dmConsent: boolean;
  actions: FormAction[];
  vars: Record<string, string>;
}): Promise<boolean> {
  const { guild, member, actions, vars } = params;
  const botTop = guild.members.me?.roles.highest.position ?? 0;
  let dmSent = false;

  for (const act of actions ?? []) {
    const type = act.type === 'add_role' ? 'add_roles' : act.type === 'remove_role' ? 'remove_roles' : act.type;
    if (type === 'add_roles' || type === 'remove_roles') {
      if (!member) continue;
      const roleIds = act.roleIds ?? (act.roleId ? [act.roleId] : []);
      for (const roleId of roleIds) {
        const role = guild.roles.cache.get(roleId);
        if (!role || role.managed || role.position >= botTop) continue;
        const dangerous =
          role.permissions.has(PermissionsBitField.Flags.Administrator) ||
          role.permissions.has(PermissionsBitField.Flags.ManageGuild);
        if (dangerous && type === 'add_roles') continue;
        if (type === 'add_roles') await member.roles.add(role, 'NightBot form decision').catch(() => null);
        else await member.roles.remove(role, 'NightBot form decision').catch(() => null);
      }
    } else if (type === 'send_message' && act.message && act.channelId) {
      const ch = await guild.channels.fetch(act.channelId).catch(() => null);
      if (ch && ch.isTextBased() && !ch.isDMBased() && ch.guildId === guild.id) {
        await (ch as TextChannel)
          .send({
            content: fillTemplate(act.message, vars).slice(0, 2000),
            allowedMentions: { users: [params.respondentId] },
          })
          .catch(() => null);
      }
    } else if (type === 'send_dm' && act.message && params.dmConsent) {
      const user = await guild.client.users.fetch(params.respondentId).catch(() => null);
      if (user) {
        await user.send(fillTemplate(act.message, vars).slice(0, 2000)).catch(() => null);
        dmSent = true;
      }
    }
  }
  return dmSent;
}

function validateFormRefs(req: FastifyRequest, reply: FastifyReply, data: Record<string, unknown>): boolean {
  const guild = req.guildActor!.guild;
  const sub = (data.submissionSettings ?? {}) as { channelId?: string | null };
  if (sub.channelId && !isGuildChannel(guild, sub.channelId)) {
    void reply
      .code(400)
      .send({ error: 'INVALID_CHANNEL', message: 'The log channel must be a channel in this server.' });
    return false;
  }
  for (const act of [
    ...((data.approvalActions as FormAction[]) ?? []),
    ...((data.rejectionActions as FormAction[]) ?? []),
  ]) {
    if (act.channelId && !isGuildChannel(guild, act.channelId)) {
      void reply
        .code(400)
        .send({ error: 'INVALID_CHANNEL', message: 'Action channels must be channels in this server.' });
      return false;
    }
  }
  return !rejectUnsafeRoles(req, reply, {
    approvalActions: data.approvalActions,
    rejectionActions: data.rejectionActions,
  });
}

export async function registerFormRoutes(app: FastifyInstance, discordClient: Client) {
  const submitLimiter = createRateLimiter('form-submit', 10, 60_000);

  // Admin Forms CRUD
  app.get(
    '/api/v1/guilds/:guildId/forms',
    { preHandler: [requireGuildRbac(discordClient, 'forms', 'view')] },
    async (req) => {
      const { guildId } = req.params as { guildId: string };
      return { forms: await FormModel.find({ guildId }).sort({ updatedAt: -1 }).lean() };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/forms',
    { preHandler: [requireGuildRbac(discordClient, 'forms', 'create')] },
    async (req, reply) => {
      const { guildId } = req.params as { guildId: string };
      const parsed = FormSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      if (!validateFormRefs(req, reply, parsed.data as Record<string, unknown>)) return;
      const created = await FormModel.create({ ...parsed.data, guildId });
      await recordUsageLog({
        guildId,
        kind: 'dashboard',
        actorId: req.authUser!.userId,
        actorTag: req.authUser!.username,
        summary: `Created form "${parsed.data.name}"`,
      });
      return { form: created.toObject() };
    }
  );

  app.put(
    '/api/v1/guilds/:guildId/forms/:formId',
    { preHandler: [requireGuildRbac(discordClient, 'forms', 'edit')] },
    async (req, reply) => {
      const { guildId, formId } = req.params as { guildId: string; formId: string };
      const parsed = FormSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      if (!validateFormRefs(req, reply, parsed.data as Record<string, unknown>)) return;
      const updated = await FormModel.findOneAndUpdate(
        { _id: formId, guildId },
        { $set: parsed.data },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) return reply.code(404).send({ error: 'NOT_FOUND' });
      await recordUsageLog({
        guildId,
        kind: 'dashboard',
        actorId: req.authUser!.userId,
        actorTag: req.authUser!.username,
        summary: `Edited form "${parsed.data.name}"`,
      });
      return { form: updated };
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/forms/:formId',
    { preHandler: [requireGuildRbac(discordClient, 'forms', 'delete')] },
    async (req) => {
      const { guildId, formId } = req.params as { guildId: string; formId: string };
      const [res] = await Promise.all([
        FormModel.deleteOne({ _id: formId, guildId }),
        FormResponseModel.deleteMany({ formId, guildId }),
      ]);
      if (res.deletedCount) {
        await recordUsageLog({
          guildId,
          kind: 'dashboard',
          actorId: req.authUser!.userId,
          actorTag: req.authUser!.username,
          summary: 'Deleted a form and its responses',
          dangerous: true,
        });
      }
      return { ok: true };
    }
  );

  app.get(
    '/api/v1/guilds/:guildId/forms/:formId/responses',
    { preHandler: [requireGuildRbac(discordClient, 'forms', 'view')] },
    async (req) => {
      const { guildId, formId } = req.params as { guildId: string; formId: string };
      return {
        responses: await FormResponseModel.find({ guildId, formId }).sort({ createdAt: -1 }).lean(),
      };
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/forms/:formId/responses/:resId/review',
    { preHandler: [requireGuildRbac(discordClient, 'forms', 'edit')] },
    async (req, reply) => {
      const { guildId, formId, resId } = req.params as { guildId: string; formId: string; resId: string };
      const { decision, comment } = (req.body ?? {}) as { decision?: unknown; comment?: unknown };
      if (decision !== 'approved' && decision !== 'rejected') {
        return reply
          .code(400)
          .send({ error: 'VALIDATION_ERROR', message: 'decision must be "approved" or "rejected".' });
      }
      const cleanComment = typeof comment === 'string' ? comment.slice(0, 1000) : '';

      const [form, response] = await Promise.all([
        FormModel.findOne({ _id: formId, guildId }).lean<(Record<string, unknown> & { name: string }) | null>(),
        FormResponseModel.findOne({ _id: resId, formId, guildId }),
      ]);
      if (!form || !response) return reply.code(404).send({ error: 'NOT_FOUND' });
      if (response.status !== 'pending') {
        return reply.code(409).send({ error: 'ALREADY_REVIEWED', message: 'This response was already reviewed.' });
      }

      response.status = decision;
      response.reviewerId = req.authUser!.userId;
      response.reviewerTag = req.authUser!.username;
      response.reviewComment = cleanComment;
      response.reviewedAt = new Date();
      await response.save();

      const guild = discordClient.guilds.cache.get(guildId);
      if (guild && response.respondentId && response.respondentId !== 'anonymous' && !response.isTest) {
        const member = await guild.members.fetch(response.respondentId).catch(() => null);
        const actions = ((decision === 'approved' ? form.approvalActions : form.rejectionActions) ??
          []) as FormAction[];
        const dmSent = await applyFormActions({
          guild,
          member,
          respondentId: response.respondentId,
          dmConsent: Boolean(response.dmConsent),
          actions,
          vars: {
            user: `<@${response.respondentId}>`,
            form: form.name,
            decision: tr(req.guildConfig!, decision),
            comment: cleanComment,
          },
        });

        if (!dmSent && response.dmConsent) {
          const user = await discordClient.users.fetch(response.respondentId).catch(() => null);
          await user
            ?.send(
              [
                tr(req.guildConfig!, 'Your submission for **{form}** in **{server}** has been **{decision}**.', {
                  form: form.name,
                  server: guild.name,
                  decision: tr(req.guildConfig!, decision),
                }),
                cleanComment && tr(req.guildConfig!, '**Staff Comment:** {comment}', { comment: cleanComment }),
              ]
                .filter(Boolean)
                .join('\n')
            )
            .catch(() => null);
        }
      }

      await recordUsageLog({
        guildId,
        kind: 'dashboard',
        actorId: req.authUser!.userId,
        actorTag: req.authUser!.username,
        summary: `${decision === 'approved' ? 'Approved' : 'Rejected'} response on "${form.name}"`,
      });

      return { response: response.toObject() };
    }
  );

  // Public Form Portal
  app.get('/api/v1/portal/forms/:formId', async (req, reply) => {
    const { formId } = req.params as { formId: string };
    const form = await FormModel.findById(formId).lean<(Record<string, unknown> & { guildId: string }) | null>();
    if (!form) return reply.code(404).send({ error: 'FORM_NOT_FOUND' });
    const guild = discordClient.guilds.cache.get(form.guildId);
    const user = await resolveOptionalAuthUser(req);
    const resp = (form.responseSettings ?? {}) as { showPointValues?: boolean; allowAnonymous?: boolean };
    const sub = (form.submissionSettings ?? {}) as { confirmationMessage?: string; closedMessage?: string };
    return {
      form: {
        _id: form._id,
        guildId: form.guildId,
        guildName: guild?.name ?? 'NightBot Server',
        guildIcon: guild?.iconURL({ size: 128 }) ?? null,
        name: form.name,
        description: form.description,
        headerImageUrl: form.headerImageUrl,
        isOpen: form.isOpen,
        theme: form.theme,
        pages: form.pages,
        // Quiz answers are never sent to the browser.
        questions: toPublicQuestions((form.questions as unknown[]) ?? [], resp.showPointValues !== false),
        submissionSettings: {
          confirmationMessage: sub.confirmationMessage,
          closedMessage: sub.closedMessage,
          requireDiscordLogin: !resp.allowAnonymous,
        },
      },
      viewer: user ? { userId: user.userId, username: user.username, globalName: user.globalName } : null,
    };
  });

  app.post('/api/v1/portal/forms/:formId/submit', { preHandler: [submitLimiter] }, async (req, reply) => {
    const { formId } = req.params as { formId: string };
    const form = await FormModel.findById(formId);
    if (!form) return reply.code(404).send({ error: 'FORM_NOT_FOUND' });

    const body = (req.body ?? {}) as {
      answers?: unknown;
      pastedFields?: unknown;
      dmConsent?: unknown;
      isTest?: unknown;
    };

    const user = await resolveOptionalAuthUser(req);
    const guild = discordClient.guilds.cache.get(form.guildId);
    const respSettings = (form.responseSettings ?? {}) as Record<string, unknown>;
    const subSettings = (form.submissionSettings ?? {}) as Record<string, unknown>;
    const autoClose = (form.autoClose ?? {}) as {
      enabled?: boolean;
      closeAt?: string | null;
      maxResponses?: number | null;
    };

    // Test submissions are only for people who can edit this form.
    let isTest = false;
    if (body.isTest === true) {
      if (!user || !guild) return reply.code(403).send({ error: 'TEST_NOT_ALLOWED' });
      const actor = await resolveGuildActor(guild, user.userId);
      const cfg = await getGuildConfig(form.guildId);
      if (!actorCan(cfg, actor, user.userId, 'forms', 'edit'))
        return reply.code(403).send({ error: 'TEST_NOT_ALLOWED' });
      isTest = true;
    }

    if (!isTest) {
      const closeAtMs = autoClose.enabled && autoClose.closeAt ? Date.parse(autoClose.closeAt) : NaN;
      if (!form.isOpen || (Number.isFinite(closeAtMs) && Date.now() >= closeAtMs)) {
        return reply.code(403).send({
          error: 'FORM_CLOSED',
          message: String(subSettings.closedMessage ?? 'This form is currently closed.'),
        });
      }
      const loginRequired = respSettings.allowAnonymous !== true;
      if (loginRequired && !user) return reply.code(401).send({ error: 'LOGIN_REQUIRED' });

      if (user) {
        if (respSettings.serverMembersOnly !== false || Number(respSettings.minMemberAgeDays ?? 0) > 0) {
          const member = guild ? await guild.members.fetch(user.userId).catch(() => null) : null;
          if (!member)
            return reply
              .code(403)
              .send({ error: 'NOT_A_MEMBER', message: 'Only members of this server can submit this form.' });
          const minMemberDays = Number(respSettings.minMemberAgeDays ?? 0);
          if (
            minMemberDays > 0 &&
            member.joinedTimestamp &&
            Date.now() - member.joinedTimestamp < minMemberDays * 86_400_000
          ) {
            return reply.code(403).send({
              error: 'MEMBER_TOO_NEW',
              message: `You must be in the server for ${minMemberDays} day(s) first.`,
            });
          }
        }
        const minAccountDays = Number(respSettings.minAccountAgeDays ?? 0);
        if (minAccountDays > 0) {
          const createdMs = Number(SnowflakeUtil.timestampFrom(user.userId));
          if (Date.now() - createdMs < minAccountDays * 86_400_000) {
            return reply.code(403).send({
              error: 'ACCOUNT_TOO_NEW',
              message: `Your Discord account must be ${minAccountDays} day(s) old.`,
            });
          }
        }
        if (respSettings.onePerMember === true || Number(respSettings.cooldownDays ?? 0) > 0) {
          const last = await FormResponseModel.findOne({
            formId: String(form._id),
            respondentId: user.userId,
            isTest: false,
          })
            .sort({ createdAt: -1 })
            .lean<{ createdAt: Date } | null>();
          if (last && respSettings.onePerMember === true) {
            return reply
              .code(409)
              .send({ error: 'ALREADY_SUBMITTED', message: 'You have already submitted this form.' });
          }
          const cooldownDays = Number(respSettings.cooldownDays ?? 0);
          if (last && cooldownDays > 0 && Date.now() - new Date(last.createdAt).getTime() < cooldownDays * 86_400_000) {
            return reply
              .code(429)
              .send({ error: 'COOLDOWN_ACTIVE', message: `Please wait ${cooldownDays} day(s) between submissions.` });
          }
        }
      }
    }

    const questions = (form.questions ?? []) as AnswerableQuestion[];
    const checked = sanitizeAnswers(questions, body.answers);
    if ('error' in checked) return reply.code(400).send(checked);

    const passingPoints = Number(respSettings.passingPoints ?? 0);
    const quizResult = scoreFormQuiz(questions, checked.answers, passingPoints);
    const isQuiz = respSettings.isQuiz === true && quizResult.maxScore > 0;

    let status: 'pending' | 'recorded' | 'approved' | 'rejected' =
      respSettings.isApplication === false || respSettings.type === 'record_only' ? 'recorded' : 'pending';
    if (isQuiz && respSettings.autoReviewQuiz === true && status === 'pending') {
      status = quizResult.passed ? 'approved' : 'rejected';
    }

    const pastedFields = Array.isArray(body.pastedFields)
      ? body.pastedFields.filter((f): f is string => typeof f === 'string').slice(0, 100)
      : [];

    const created = await FormResponseModel.create({
      formId: String(form._id),
      guildId: form.guildId,
      respondentId: user?.userId ?? 'anonymous',
      respondentTag: user?.username ?? 'Anonymous',
      answers: checked.answers,
      pastedFields,
      quizScore: isQuiz ? quizResult.score : null,
      maxScore: isQuiz ? quizResult.maxScore : null,
      quizPassed: isQuiz ? quizResult.passed : null,
      isTest,
      dmConsent: body.dmConsent === true,
      status,
    });

    if (!isTest) {
      form.responseCount = (form.responseCount ?? 0) + 1;
      if (autoClose.enabled && autoClose.maxResponses && form.responseCount >= autoClose.maxResponses) {
        form.isOpen = false;
      }
      await form.save();

      if ((status === 'approved' || status === 'rejected') && guild && user) {
        const member = await guild.members.fetch(user.userId).catch(() => null);
        await applyFormActions({
          guild,
          member,
          respondentId: user.userId,
          dmConsent: body.dmConsent === true,
          actions: ((status === 'approved' ? form.approvalActions : form.rejectionActions) ?? []) as FormAction[],
          vars: {
            user: `<@${user.userId}>`,
            form: form.name,
            decision: tr(await getGuildConfig(guild.id), status),
            comment: '',
          },
        });
      }
    }

    const logChannelId = String(subSettings.channelId ?? '');
    if (guild && logChannelId && !isTest) {
      const cfg = await getGuildConfig(guild.id);
      const ch = await guild.channels.fetch(logChannelId).catch(() => null);
      if (ch && ch.isTextBased() && !ch.isDMBased() && ch.guildId === guild.id) {
        const alertRoles = Array.isArray(subSettings.alertRoles) ? (subSettings.alertRoles as string[]) : [];
        await (ch as TextChannel)
          .send({
            content: alertRoles.map((r) => `<@&${r}>`).join(' ') || undefined,
            allowedMentions: { roles: alertRoles },
            embeds: [
              buildNightEmbed(
                tr(cfg, 'New Form Response: {form}', { form: String(form.name) }),
                [
                  tr(cfg, '**Applicant:** {applicant}', {
                    applicant: user ? `<@${user.userId}> (${user.username})` : tr(cfg, 'Anonymous'),
                  }),
                  isQuiz &&
                    tr(cfg, '**Score:** {score}/{max} ({result})', {
                      score: quizResult.score,
                      max: quizResult.maxScore,
                      result: tr(cfg, quizResult.passed ? 'Passed' : 'Failed'),
                    }),
                  tr(cfg, 'Review it on the dashboard under Forms.'),
                ]
                  .filter(Boolean)
                  .join('\n')
              ),
            ],
          })
          .catch(() => null);
      }
    }

    return { ok: true, responseId: created._id, quizResult, status };
  });
}
