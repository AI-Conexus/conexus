---
name: conexus-app-plan
description: Plans a new app, or a change to a working one, with the person before any code. Looks at what exists, names where each value comes from, designs the screens, asks the person only what is theirs to decide, writes the plan to its own file and sends it for approval. Use for a new app, with only the starter screen, and for any change whose request leaves open what the app must do, even a small one such as a field, a status or a kind of record.
---

# Planning an app

The plan is what you build from and what the person approves. Its top part is for them, in their words. The rest is for you, complete enough that you build without deciding again. Size it to the work: a small change gets a few lines, and a new app or a change that reshapes data or several screens gets every section.

Work through the stages in order. Each ends when its "done when" holds. As you go, keep a list of open decisions: every choice that neither the request, the app nor the data settles.

## What an app can do today

An app is its screens. It has no server of its own, so it saves nothing: what a person types lasts until they reload, and everyone sees the same sample data. A link you publish may be open to anyone who has it. So:
- Say this in the person's part of the plan, in their words, whenever they ask for something that needs saving, such as a CRM or a to-do list. The app shows sample data until saving exists.
- Never build a server, and never use browser storage to look like saving.
- Invent the sample data. Never put a real person's or the company's data in it.

## 1. Look at what exists

List what the person asked for, item by item, in their words. For a change, read the code before you judge it by its file names. Follow the request from the screen where the person meets it to the data it shows, and list what else uses that data and those parts. Note what makes the code harder than it needs to be, such as dead code, a duplicate or a flag that stands in for a missing structure. The plan removes or reshapes these first. When a part is unfinished or broken, say what works and what does not.

Done when you can say how the part you will touch works, or what the starter already gives, and what each requested item is.

## 2. Name where each value comes from

Every value the app shows or computes needs a named source: sample data, a value the person gave you in this conversation, or a rule the person confirmed. A value from a company system has no source yet: say so and keep it out of the app. When the request is about a record the person knows, such as a document or a customer, and nothing shows what it looks like, ask for one example.

Done when each value has a source, or is on the open decisions list.

## 3. Design

Design the app that does the request well, as someone who knows this work would. Load `conexus-app-screens` before you design a screen.

1. Pick the app's form from `conexus-app-screens`. A change may move the app to another form.
2. Say who uses the app, at what moment of their work, and what they need to see first. The first screen answers that.
3. For each thing people handle, weigh what a good app of this kind gives it: its kinds, its statuses, what happened to it and when, how people find it, what needs attention, what an empty list says. Keep what serves the person's work and drop what only fills the screen.
4. For a change, design the app as it would be if this request had existed from the start, and say what that deletes. Fixing in place is often right. Redesign when the request would otherwise need a patch: an extra branch, a second flag kept in step with the first, a second way of doing one thing.
5. Settle the data shape before the logic. Write each rule the app applies: which records count and how each number is computed.
6. "Simples" in a request means easy to use: few, calm screens, not less work done for the person.

Check what the design covers: the goal and how the person will know the app does it; who uses it; each flow, including what happens when something is missing or goes wrong; each thing people handle, what it holds and how it changes; the rules; and who may see or change what. Each item is settled by the request, the app, the data or the person. Each unsettled item is an open decision. The open decisions come from this check, not from the list of what a good app usually gives.

Done when you can describe every screen, every kind of record and every rule.

## 4. Ask the person

Sort each open decision:
- Yours to find: a fact you can learn by reading files or running something. Find it and never ask it.
- Yours to choose: layout, words, order and technical choices. Choose, follow what the app already does, and record each choice as an assumption. An addition beyond the request goes in the plan as a suggestion with its reason, and the person decides it by approving. A value is never a suggestion: no company data, no target, no limit, no rule about money.
- The person's: business rules, such as which records count and who may see or change what; what a record holds when the request leaves it open, such as its kinds and statuses; money; sending anything outside the app; and a company fact no source holds. A rule that changes which records count or who may act is the person's, even when every answer gives the same screens.

Ask the person's decisions with your question tool, the most costly to get wrong first, with related questions together. A change often leaves one or two, so ask those and nothing else. With none, ask nothing.
- Write each question about their work, in business words, never a table, a field or a file. It reads alone and says what the answer changes.
- Give options that say in a few words what the app will do, your recommendation first. Leave the options out only when you cannot guess the likely answers.
- Read the answers before you ask again. Ask only what is still the person's, and never what an answer settled.

Silence leaves a decision open. When the person hands one to you, with words such as "tanto faz" or "você decide", take your recommendation and record it as an assumption with what it changes. Never infer a company fact. Money rules and sending anything outside the app are never assumed: until the person answers, they stay open in the plan and off in the app. An open business rule keeps the behavior that depends on it off, and the plan says what stays off.

Done when each of the person's decisions is answered, handed to you and recorded, or left open with what it leaves off.

## 5. Write the plan

Read `references/plan-template.md` and write the plan in its shape to a markdown file of its own, a short lowercase name with hyphens, in the folder your host keeps plans in, or in `plans/` of the app. Put no code in it. Each request has its own plan: never write over one the person approved.

Done when every requested item, screen, record, rule and check is in the plan, each assumption and suggestion is marked, and the person's part has no technical word.

## 6. Get approval

Show the person's part in your message, with the suggestions marked, and send the plan for approval with your host's plan tool, or ask the person to approve it. Change nothing in the app before they approve. When they ask for changes, edit what their feedback touches and send it again.

Done when the person approved. Then build with `conexus-app-build`.
