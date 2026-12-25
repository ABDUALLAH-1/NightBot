import React, { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { tx } from './i18n/tx.js';

const LandingPage = lazy(() => import('./pages/LandingPage.js').then((m) => ({ default: m.LandingPage })));
const ServersPage = lazy(() => import('./pages/ServersPage.js').then((m) => ({ default: m.ServersPage })));
const DocsPage = lazy(() => import('./pages/DocsPage.js').then((m) => ({ default: m.DocsPage })));
const AccountRobloxPage = lazy(() =>
  import('./pages/AccountRobloxPage.js').then((m) => ({ default: m.AccountRobloxPage }))
);
const PublicFormPage = lazy(() => import('./pages/PublicFormPage.js').then((m) => ({ default: m.PublicFormPage })));
const PublicBanAppealPage = lazy(() =>
  import('./pages/PublicBanAppealPage.js').then((m) => ({ default: m.PublicBanAppealPage }))
);
const DashboardHome = lazy(() => import('./pages/DashboardHome.js').then((m) => ({ default: m.DashboardHome })));
const SettingsPage = lazy(() => import('./pages/SettingsPage.js').then((m) => ({ default: m.SettingsPage })));
const CommandsPage = lazy(() => import('./pages/CommandsPage.js').then((m) => ({ default: m.CommandsPage })));
const UsageLogsPage = lazy(() => import('./pages/UsageLogsPage.js').then((m) => ({ default: m.UsageLogsPage })));

const AutomodPage = lazy(() => import('./pages/plugins/AutomodPage.js').then((m) => ({ default: m.AutomodPage })));
const AutoPunishPage = lazy(() =>
  import('./pages/plugins/AutoPunishPage.js').then((m) => ({ default: m.AutoPunishPage }))
);
const AutoReplyPage = lazy(() =>
  import('./pages/plugins/AutoReplyPage.js').then((m) => ({ default: m.AutoReplyPage }))
);
const AutoSlowmodePage = lazy(() =>
  import('./pages/plugins/AutoSlowmodePage.js').then((m) => ({ default: m.AutoSlowmodePage }))
);
const BanAppealPage = lazy(() =>
  import('./pages/plugins/BanAppealPage.js').then((m) => ({ default: m.BanAppealPage }))
);
const CustomCommandsPage = lazy(() =>
  import('./pages/plugins/CustomCommandsPage.js').then((m) => ({ default: m.CustomCommandsPage }))
);
const FormsListPage = lazy(() =>
  import('./pages/plugins/FormsListPage.js').then((m) => ({ default: m.FormsListPage }))
);
const FormEditorPage = lazy(() =>
  import('./pages/plugins/FormEditorPage.js').then((m) => ({ default: m.FormEditorPage }))
);
const FormReviewPage = lazy(() =>
  import('./pages/plugins/FormReviewPage.js').then((m) => ({ default: m.FormReviewPage }))
);
const JoinVerificationPage = lazy(() =>
  import('./pages/plugins/JoinVerificationPage.js').then((m) => ({ default: m.JoinVerificationPage }))
);
const SecurityPage = lazy(() => import('./pages/plugins/SecurityPage.js').then((m) => ({ default: m.SecurityPage })));
const ServerBackupPage = lazy(() =>
  import('./pages/plugins/ServerBackupPage.js').then((m) => ({ default: m.ServerBackupPage }))
);
const SocialAlertsPage = lazy(() =>
  import('./pages/plugins/SocialAlertsPage.js').then((m) => ({ default: m.SocialAlertsPage }))
);
const TicketsPage = lazy(() => import('./pages/plugins/TicketsPage.js').then((m) => ({ default: m.TicketsPage })));
const VoicePage = lazy(() => import('./pages/plugins/VoicePage.js').then((m) => ({ default: m.VoicePage })));
const VerifyPage = lazy(() => import('./pages/VerifyPage.js').then((m) => ({ default: m.VerifyPage })));
const BirthdaysPage = lazy(() =>
  import('./pages/plugins/BirthdaysPage.js').then((m) => ({ default: m.BirthdaysPage }))
);
const NightNewsPage = lazy(() =>
  import('./pages/plugins/NightNewsPage.js').then((m) => ({ default: m.NightNewsPage }))
);
const GiveawaysPage = lazy(() =>
  import('./pages/plugins/GiveawaysPage.js').then((m) => ({ default: m.GiveawaysPage }))
);
const EconomyPage = lazy(() => import('./pages/plugins/EconomyPage.js').then((m) => ({ default: m.EconomyPage })));
const InviteTrackerPage = lazy(() =>
  import('./pages/plugins/InviteTrackerPage.js').then((m) => ({ default: m.InviteTrackerPage }))
);
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage.js').then((m) => ({ default: m.LeaderboardPage })));
const LevelsPage = lazy(() => import('./pages/plugins/LevelsPage.js').then((m) => ({ default: m.LevelsPage })));
const LoggingPage = lazy(() => import('./pages/plugins/LoggingPage.js').then((m) => ({ default: m.LoggingPage })));
const MessageBuilderPage = lazy(() =>
  import('./pages/plugins/MessageBuilderPage.js').then((m) => ({ default: m.MessageBuilderPage }))
);
const ModerationPage = lazy(() =>
  import('./pages/plugins/ModerationPage.js').then((m) => ({ default: m.ModerationPage }))
);
const ReactionRolesPage = lazy(() =>
  import('./pages/plugins/ReactionRolesPage.js').then((m) => ({ default: m.ReactionRolesPage }))
);
const RecurringRemindersPage = lazy(() =>
  import('./pages/plugins/RecurringRemindersPage.js').then((m) => ({ default: m.RecurringRemindersPage }))
);
const ReportPage = lazy(() => import('./pages/plugins/ReportPage.js').then((m) => ({ default: m.ReportPage })));
const RobloxPage = lazy(() => import('./pages/plugins/RobloxPage.js').then((m) => ({ default: m.RobloxPage })));
const StarboardPage = lazy(() =>
  import('./pages/plugins/StarboardPage.js').then((m) => ({ default: m.StarboardPage }))
);
const SuggestionsPage = lazy(() =>
  import('./pages/plugins/SuggestionsPage.js').then((m) => ({ default: m.SuggestionsPage }))
);
const WelcomePage = lazy(() => import('./pages/plugins/WelcomePage.js').then((m) => ({ default: m.WelcomePage })));

export function App() {
  // Draws every page again when the language changes, without losing what is being edited.
  const { i18n } = useTranslation();
  return (
    // Tells the components which way the arrow keys go and what to say to screen readers.
    <I18nProvider locale={i18n.language === 'ar' ? 'ar-AE-u-nu-latn' : 'en-US'}>
      <Suspense
        fallback={
          <div className="min-h-screen bg-background flex items-center justify-center text-sm text-muted">
            {tx('Loading NightBot...')}
          </div>
        }
      >
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/servers" element={<ServersPage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="/account/roblox" element={<AccountRobloxPage />} />
          <Route path="/forms/:formId" element={<PublicFormPage />} />
          <Route path="/appeal/:guildOrVanity" element={<PublicBanAppealPage />} />
          <Route path="/leaderboard/:guildId" element={<LeaderboardPage />} />
          <Route path="/verify/:token" element={<VerifyPage />} />

          <Route path="/dashboard/:guildId" element={<DashboardHome />} />
          <Route path="/dashboard/:guildId/settings" element={<SettingsPage />} />
          <Route path="/dashboard/:guildId/commands" element={<CommandsPage />} />
          <Route path="/dashboard/:guildId/usage-logs" element={<UsageLogsPage />} />

          <Route path="/dashboard/:guildId/automod" element={<AutomodPage />} />
          <Route path="/dashboard/:guildId/auto-punish" element={<AutoPunishPage />} />
          <Route path="/dashboard/:guildId/auto-reply" element={<AutoReplyPage />} />
          <Route path="/dashboard/:guildId/auto-slowmode" element={<AutoSlowmodePage />} />
          <Route path="/dashboard/:guildId/ban-appeal" element={<BanAppealPage />} />
          <Route path="/dashboard/:guildId/custom-commands" element={<CustomCommandsPage />} />
          <Route path="/dashboard/:guildId/forms" element={<FormsListPage />} />
          <Route path="/dashboard/:guildId/forms/:formId" element={<FormEditorPage />} />
          <Route path="/dashboard/:guildId/forms/:formId/responses" element={<FormReviewPage />} />
          <Route path="/dashboard/:guildId/join-verification" element={<JoinVerificationPage />} />
          <Route path="/dashboard/:guildId/birthdays" element={<BirthdaysPage />} />
          <Route path="/dashboard/:guildId/nightnews" element={<NightNewsPage />} />
          <Route path="/dashboard/:guildId/giveaways" element={<GiveawaysPage />} />
          <Route path="/dashboard/:guildId/economy" element={<EconomyPage />} />
          <Route path="/dashboard/:guildId/invite-tracker" element={<InviteTrackerPage />} />
          <Route path="/dashboard/:guildId/levels" element={<LevelsPage />} />
          <Route path="/dashboard/:guildId/logging" element={<LoggingPage />} />
          <Route path="/dashboard/:guildId/message-builder" element={<MessageBuilderPage />} />
          <Route path="/dashboard/:guildId/moderation" element={<ModerationPage />} />
          <Route path="/dashboard/:guildId/reaction-roles" element={<ReactionRolesPage />} />
          <Route path="/dashboard/:guildId/recurring-reminders" element={<RecurringRemindersPage />} />
          <Route path="/dashboard/:guildId/report" element={<ReportPage />} />
          <Route path="/dashboard/:guildId/roblox" element={<RobloxPage />} />
          <Route path="/dashboard/:guildId/security" element={<SecurityPage />} />
          <Route path="/dashboard/:guildId/server-backup" element={<ServerBackupPage />} />
          <Route path="/dashboard/:guildId/social-alerts" element={<SocialAlertsPage />} />
          <Route path="/dashboard/:guildId/starboard" element={<StarboardPage />} />
          <Route path="/dashboard/:guildId/suggestions" element={<SuggestionsPage />} />
          <Route path="/dashboard/:guildId/tickets" element={<TicketsPage />} />
          <Route path="/dashboard/:guildId/voice" element={<VoicePage />} />
          <Route path="/dashboard/:guildId/welcome" element={<WelcomePage />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </I18nProvider>
  );
}

export default App;
