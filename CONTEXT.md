# NightBot

An all-in-one Discord bot with a web dashboard, where server staff set up everything the bot does in their server.

## Language

**Plugin**:
A part of NightBot with its own dashboard page and its own on/off switch in each server.
_Avoid_: Module, feature, addon

**Feature**:
A single ability or option inside a Plugin. It has no dashboard page of its own.
_Avoid_: Plugin, sub-plugin

**Bot Language**:
The language NightBot uses in its Discord messages, chosen once per server. It is separate from the Dashboard Language.
_Avoid_: Locale, server language

**Dashboard Language**:
The language one person sees on the website, chosen by that person.
_Avoid_: Locale, Bot Language

**Honeypot Channel**:
A trap channel that no real member has a reason to post in, so any account that posts there is treated as a spam or hacked account.
_Avoid_: Trap, bait channel
