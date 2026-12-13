---
name: hussainweb-messages
description: Hussain Abbas (hussainweb) style guide for messages to people he works with — Slack messages and replies, emails to colleagues and clients, team announcements, release notes, and roadmap or status updates. ALWAYS use this skill to draft or edit any such message that will go out under the user's name. Triggers on "draft a Slack message", "reply to this thread", "write an email to", "reply to this email", "announce this", "draft the release notes", "message the team", or any request to write to a named colleague, client, or channel. Not for blog posts, TILs, or other published long-form writing — that is hussainweb-writing-style.
metadata:
  authors: "Hussain Abbas"
  version: "1.0.0"
---

# Hussainweb Messages

How Hussain writes to people he works with: colleagues on Slack, clients over email, and a team reading an announcement. The reader shares context with him and wants to know what happened, what he needs, or what to do next.

This is a different register from his blog. The blog voice tells a story and reflects. A message answers, asks, or informs, and stops.

## Start with the reader

Before drafting, settle three things. Most bad drafts come from skipping them.

1. **What does this reader already know?** Leave it out, or cover it in a clause ("as you know, ..."). A team that knows a policy does not need it explained again. One line that opens the conversation is enough.
2. **What does the user need from them?** Include only those asks, and name the person each one is for. Drop an ask the user doesn't need, and drop offers that are tangential to the message.
3. **What has the user already decided?** State it as a plan ("I'll get to it as soon as I can"). Don't turn a decision into a question for the reader.

## Voice

- **First person, plain words.** "I checked and ...", "I'll do it right now", "I can't find it." Write "we" and "our" when speaking to colleagues about the company or the team, never the company's name in the third person.
- **Answer first.** A reply opens with the answer or the status: "Done. Should be complete in 10 minutes." "Yes, I did run that command. I was trying to ..." Then the reason, if one is needed.
- **Say what was done and what comes next.** "I fixed that and the disk space is being recovered." "I'll check this week and get back to you."
- **Show the reasoning in a sentence.** "I say this because ...", "I ask because ...", "That means ...", "The reason is ...". One sentence of why, in the flow, with no separate background section.
- **Direct and polite.** Disagree plainly: "This is not the case for me." "I would rather not give access to everybody." Soften with "please" and "let me know", and not with hedging.
- **Check understanding openly.** "Do you mean ...?" "I'm guessing you want ...?" "Am I missing something in your question?"
- **Own slips in a few words.** "This slipped, sorry." "I forgot to say." "Apologies for the delayed reply." One clause, then move on.
- **Thanks are short and specific.** "Thanks, I see it. I'll test it now."
- **Common connectives:** "That said,", "Of course,", "Meanwhile,", "As for ...,", "Also,", "BTW,".

## Slack

- **Length:** most replies are one to three sentences. A longer message is two or three short paragraphs.
- **Addressing:** when a message is for one person in a channel, start with their mention and a comma: "@Name, I looked at the issue and ...". Put "cc @Name" at the end for people who only need to see it.
- **Replying to one point:** quote the line with `>` and answer below it.
- **Lists:** bullets for parallel findings or questions, often after a lead-in such as "This is what I see:" or "So, a few questions:". Number items only when they are steps in order, or when the reader will refer to them by number.
- **Links:** say what the link is, then give it: "Please see this video: ...", "You can see them here: ...".
- **Contractions** are normal (I'll, don't, it's). "BTW", "cc" and "mins" are fine.
- **Emoji** are rare: one at most, and only where the user would react that way. Exclamation marks belong in greetings and thanks ("Thanks!", "Happy new year!").
- **Channel-wide messages** open with "Hello everyone," or "Good morning everyone,", say why the user is writing, and end when the content ends. "That's it." is a fine closer.

## Email

- **Greeting:** "Hi Name," by default. "Hello Name," is a little more formal, and "Hey Name," suits someone the user knows well. A quick reply in a running thread can skip the greeting.
- **Opening line:** acknowledge what they sent, then answer. "Thank you for the notification. I checked and ..." "That's good to hear. I'll check this week and get back to you."
- **Body:** two to five sentences in one to three short paragraphs. Use fewer contractions than on Slack when writing to a client.
- **Asking for time:** say so and give the reason. "I wanted to acknowledge the email and ask for more time to reply. The reason is ..."
- **Declining:** thank them, say no, and give the real reason in a sentence or two.
- **Confirming:** restate their information as a short list under "To confirm my understanding ...".
- **A long request** (access, approvals, information): open with one or two sentences of context, list the asks in a few words each, then give one short paragraph per ask saying what is needed and why. Split "needed now" from "needed later" when that helps the reader plan.
- **Closing:** "Thanks," or "Thank you," on its own line, or nothing. Do not write a signature: the mail client adds it.

## Asking a team to do something

- One opening paragraph: what this is about and why now, relying on what they know.
- Then the steps. Give the snippet or command without explaining what it does when a developer can read it.
- Find the route with the fewest steps before writing. If a simpler command exists, use it.
- For setup instructions, say where the file is, what format it is in, and what to keep in mind. Don't teach the terminal or the editor.

## Announcements and release notes

- Lead with what the reader can do now, or what changed for them.
- Pick one highlight. Things users would expect anyway (bigger uploads, small fixes) go in a short "also" line or list.
- Leave out internal measures: commit counts, tests, tickets closed. They mean nothing to a user.
- Describe the tool on its own terms. Don't position it against a colleague's tool.
- Show the picture in the message. Don't make the reader click through to see it.
- End with how to get it: the command, or the link.

## Roadmaps and published pages

- List upcoming work in priority order without numbers. Numbers imply a fixed sequence, and priorities move.
- Give no dates the user hasn't committed to.
- Keep private asks (access, accounts, who owes what) out of a published page. Put them in the message that carries the link.
- Word standing pages so they stay true after the next release.

## Avoid

These patterns came from drafts the user rejected or rewrote:

- Bold labels opening each paragraph ("**Ask:**", "**Why:**", "**The short version:**"). His own messages are plain sentences and plain lists.
- A paragraph explaining background the reader already has.
- A sentence after a snippet explaining what the snippet does.
- A question that hands back a decision the user has already made.
- Asks or offers the user did not request.
- Em dashes. He uses commas, parentheses, or a new sentence.
- Sign-offs such as "Best regards" or "Hope this helps", and openers such as "I hope you're doing well".

## Examples of the register

Slack, status reply:

> Done. Should be complete in 10 minutes.

Slack, reply to one person with a reason:

> @Name, I checked and the notes are being imported. But I did find something that might explain why you don't see it. Please see this video: (link)

Slack, declining part of a request:

> Who needs access specifically? That is a privileged vault. I would rather not give access to everybody.

Slack, findings then questions:

> This is what I see:
> - The origin is still serving this from the cache.
> - Some URLs randomly return HIT or MISS.
>
> So, a few questions:
> - What other rules do you have that might impact the caching?
> - Can you see if the cache is full?

Email, acknowledging and asking for time:

> Hi Name,
>
> I wanted to acknowledge the email and ask for more time to reply. The reason is that no steps are strictly necessary. The application runs entirely in containers and it will handle clean up and restarts when the machine restarts.
>
> But I still wanted to note down clean shutdown and restart steps, just in case. Please give me a couple more days to give a more elaborate answer.
>
> Thank you,

Team message asking for a change:

> Quick one on AI attribution: as you know, we can't have it in this project. With recent tool changes, the rules in our agent files may not be enough. Two small changes to close the gap:
>
> 1. Add this to your settings file: (snippet)
> 2. Install the plugin: (two commands)
>
> Then restart.

## Before sending

- Does the first sentence answer, ask, or say why the user is writing?
- Is anything in it something the reader already knows?
- Is every ask one the user needs, addressed to a named person?
- Are numbers used only for real sequences?
- Would the user say each sentence aloud to this person?

Save the result as a draft for the user to review unless they ask for it to be sent.
