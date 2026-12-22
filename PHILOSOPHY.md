# Mediant — Philosophy

**Mediant makes it effortless to express precise intentions.**

Mediant is an orientation tool first. Its purpose is to help you understand what matters now, trust that nothing important has been forgotten, and get on with your life.

The same idea can be a commitment, a possibility or an enduring interest. Only you can decide what it means to you.

- **The person** thinks precisely about what they intend.
- **The information model** represents that intention precisely.
- **The interface** makes it effortless to express.

Each has its own responsibility. None should have to compensate for shortcomings in the others.

## 1. Orientation, not engagement

Opening Mediant should answer a few questions within seconds: What is approaching its deadline? What is happening today? What lies ahead? What can I do when I have time?

The agenda brings these answers together in a single, curated view. Placement, typography and colour communicate relevance without requiring navigation between separate lists. A rolling calendar reflects the present moment rather than imposing a fixed working week. Less immediately relevant material can be folded away without being lost.

Optimise the time from opening the app to mental orientation, not the amount of time spent in the app. A short, successful session is a desirable outcome.

## 2. Peace of mind, not productivity points

The purpose of an agenda is mental relief, not productivity as measured by the agenda itself.

Mediant should not reward task counts, streaks or arbitrary daily targets. Once such measures become targets, they can displace the goals they were meant to serve: a manifestation of Goodhart's law.

A good day may involve completing fifteen tasks, one task or none. It may involve deciding that several commitments are no longer worth keeping. The application is not in a position to judge.

**Someday/Maybe** gives you a place to keep an interesting idea without making a commitment. The Org keywords `SOMEDAY/MAYBE`, `SOMEDAY` and `MAYBE` express that same choice. **Waiting for** records matters that depend on something outside your immediate control. A long wait need not feel like a personal failure.

Even accurate information has an attentional cost. Show counts, indicators and other metadata when they help the user make a decision, not merely because they are available.

## 3. GTD-native, not merely GTD-compatible

There is a difference between an application that can accommodate a GTD workflow and one that understands its underlying semantics.

A GTD-compatible task manager may use tags to represent Waiting for and Someday/Maybe, require custom filtered lists to separate them from active commitments, and leave the user responsible for keeping those tags mutually exclusive. If the model provides only one date field, the user must choose whether it represents a scheduled date or a deadline; both cannot be represented independently as structured data. Such conventions can work, but their meaning is maintained by the user rather than understood by the software.

Mediant makes these distinctions part of its data model. Task states express different kinds of commitment, while tags describe contexts. A scheduled date indicates when something is intended to happen; a deadline indicates when it must be done. Both are independent of task state, and an event need not be a task at all. The agenda draws on these semantics to organise information without requiring the user to construct and maintain a separate workflow.

Being GTD-native, however, does not mean enforcing GTD as a methodology. A thought can begin as ordinary prose and acquire a task state, date or other metadata when useful. There is no need to turn every act of capture into a formal clarification process.

GTD is an underlying grammar for expressing commitments, not an administrative procedure imposed on the user. Its complexity belongs in the model, not in the daily routine.

### Derive what can be derived

Mediant should infer state from the information people have already provided. Capture, clarification and organisation are independent actions. They can happen together, weeks apart or never.

The Inbox illustrates this principle. A top-level heading in `inbox.org` appears there while it has no project designation, task state, active timestamp or planning date. Removing the last of these properties brings it back. Filing the heading elsewhere keeps it out. The document already tells us everything we need without a separate processing flag.

A project can stay in the same file as the thought that started it. Once the outcome is clear, it belongs in Projects. When its last action is complete, the outline gives Mediant enough information to ask whether the outcome has been achieved.

## 4. Documents before task objects

Life is not composed exclusively of discrete, actionable tasks.

"I have a ticket to the Christmas concert" is a perfectly good agenda entry. It is information about one's life, not an object to be managed or checked off.

In Mediant, actions, events and deadlines can arise naturally in documents alongside reflections, project descriptions, plans and other context. A three-page exploration can contain a single **Someday/Maybe** heading without requiring a separate task-management workflow.

The agenda is a projection of these documents. It selects relevant information while preserving the connection to its source. Editing that projection should change the intended source content, without silently altering or discarding unrelated material.

## 5. Data independence

The user's information should exist independently of Mediant.

Org files are documents in their own right. They remain readable, editable and useful in Emacs and other tools. Mediant does not need to own the information in order to provide a valuable interface to it.

Where practical, synchronisation belongs to the surrounding infrastructure rather than to each individual application. Mediant should work with files managed by the user's existing tools while protecting source integrity and handling conflicting changes explicitly.

The ability to stop using Mediant without a data migration is a feature, not a business problem.

## 6. Semantic richness, interaction simplicity

A simple interface need not rest on a simplistic data model.

When a useful distinction is absent from the model, users must often compensate through conventions, manual organisation or repeated decisions. A richer model can make the everyday interaction simpler by letting the software absorb that complexity.

Quick capture, direct editing and automatic agenda curation should reduce friction without introducing unnecessary rituals. Defaults should work without extensive configuration. Features should remain discoverable without demanding attention when they are not needed.

The goal is not minimal functionality. It is minimal unnecessary effort.

## 7. Expressiveness must earn its keep

Mediant is a useful application based on Org, not an attempt to exhaust the entire Org specification.

Support for additional syntax, metadata or calendar semantics should be motivated by actual use cases, meaningful interoperability benefits or a demonstrable reduction in maintenance. Theoretical completeness is not, by itself, sufficient justification. Unsupported constructs should be preserved where possible, and limitations should be documented.

Every feature must earn its keep. Its cost includes not only implementation, but also testing, maintenance, security and the cognitive burden it may introduce. Compatibility and future flexibility can be valuable, but they do not exempt a feature from this assessment.

Apply the same principle to architecture. Replacing a working subsystem is justified by a concrete improvement, not by technological uniformity. Assess the total complexity removed and introduced, including compatibility, testing and deployment.

Interesting experiments and possible features belong in [SOMEDAY.md](SOMEDAY.md) until there is a reason to pursue them. An idea can be worth preserving without being worth implementing.

## 8. Org is the storage format, not the user interface

Once configured, Mediant should be usable by someone who has never heard of Org, Emacs or plain text. Knowledge of the underlying format may enrich the experience, but must never be a prerequisite for ordinary use. This is the Bjørnar test.

Expose user intent rather than implementation mechanics. A person should be able to remove a deadline, move a recurring appointment or recover an interrupted edit without understanding timestamps, property drawers, document hierarchy or serialisation. The software should handle the structural consequences while preserving the source and unrelated information.

Advanced capabilities may remain available without becoming part of the ordinary user's experience. A documented shortcut or configuration mechanism need not become another control in the interface.

The visual interface and direct editing in Emacs are complementary ways of working with the same information. Freedom to handle complexity should not imply an obligation to do so.

## 9. Org is a foundation, not a ceiling

Mediant builds upon Org without treating its existing semantics as the limit of what an agenda can express. Compatibility is valuable, but semantic purity and feature parity with Emacs are not ends in themselves.

Where the standard model lacks a useful distinction, prefer a small, declarative extension over an elaborate combination of mechanisms that obscures the user's intent. Use existing Org semantics when they fit the problem; extend them when doing so produces a better model.

Mediant's recurrence exceptions, occurrence-specific notes, series cutoffs and optional anniversary year counts illustrate this approach. They use ordinary Org properties, travel with the document, and compose with the existing recurrence model. Plain Org retains the underlying entries and repeaters, while the optional Emacs integration interprets the additional semantics.

Extensions should remain readable, portable and source-preserving. Their behaviour and limitations should be documented, including how the document behaves in tools that do not interpret the extensions. Prefer capabilities that compose with existing functionality over parallel models that duplicate it.

The goal is not to implement Org for its own sake, but to make a useful agenda on an open, extensible foundation.

## 10. Calendar semantics, not calendar programs

Mediant models calendar semantics rather than evaluating calendar programs. A recurrence is more than a set of matching dates: it is a series whose occurrences can be identified, moved, cancelled, annotated and edited. Being able to evaluate an expression does not imply being able to understand or safely modify the intent behind it.

Ordinary Org timestamps and repeaters remain the preferred representation for simple recurrence. For advanced recurrence patterns, the chosen direction is a declarative `RRULE` property using a documented subset of iCalendar semantics. The original timestamp supplies the start date and time; one recurrence rule is authoritative. The supported subset should grow in response to concrete needs, not to achieve theoretical completeness.

Recurrence rules should compose with occurrence exceptions, occurrence-specific notes, series boundaries and the visual editing model. A user should not need to know which source representation is used. The optional Emacs integration should interpret the same supported calendar semantics.

Diary sexp evaluation, including individual diary functions, is deliberately outside Mediant's scope. Even delegating evaluation to Emacs would not solve the problem of semantically editing arbitrary calendar programs. Preserve diary expressions in the source without evaluating or silently converting them. They remain available to Emacs and other tools that support them.

A full calendar may emerge incrementally from this model, but the agenda remains an orientation tool first. Calendar interoperability is a legitimate reason to extend the model; implementing an entire calendar standard is not a goal in itself.

## 11. Flexibility through composition

Mediant provides a small set of well-defined concepts that can be combined freely. Each has a clear meaning, and their interactions follow predictable rules.

Suppose you have a ticket to a concert and are later invited to perform. The same heading can now record when you plan to start rehearsing, when you need to be ready and when the concert takes place. Completing the preparations should leave the concert on your calendar.

For each combination, Mediant should define what appears in the agenda, when reminders fire, what repeats and what marking a task done changes.

Users should be free to express the complexity of their lives without having to design the system that manages it.

## 12. Complexity belongs where it originates

A simple commitment should be simple to record. A complex commitment should be possible to describe accurately.

People should be able to start describing something before deciding how to classify it. A dentist's appointment on Tuesday may need only a title and a date.

You can still be considering whether to apply to a music programme while already waiting for a reply from your singing teacher. The application deadline belongs with the decision to apply. A separate WAITING heading under it lets you track the reply. When the teacher answers, you can mark that heading DONE and leave the decision open.

Familiar concepts can describe many situations. Each new combination should make sense to someone who already understands its parts.

Mediant should never require users to simplify their intentions to accommodate the limitations of the application.

## 13. Outcomes outlive their actions

A project represents a desired outcome. Its actions represent the work currently understood to be necessary to achieve it.

A project may exist before its first action is identified, while progress depends on others, and after every recorded action has been completed.

Mediant should help users recognise when a commitment needs renewed attention, while leaving the judgement of whether an outcome has been achieved to them.

## 14. Membership and meaning

Tags express membership. Their declared types give that membership meaning.

A tag may begin as an informal way to group related information. Declaring it as an area of focus gives it a lasting place in Mediant without reorganising the information.

A project represents an outcome to achieve. An area represents something the user wishes to maintain, develop or remain engaged with. An area can be well cared for even when it has no open actions.

## 15. Sophistication without friction

Mediant assumes that its users care about the distinctions it represents.

A deadline, a scheduled action, an event, a project and an area of focus express different things. Preserving these distinctions is part of the value of the software.

A specialised audience deserves the same clarity, care and attention to interaction design as a general audience.

Users should be able to discover additional capabilities as their needs develop, without having to accommodate the full complexity of the system in every interaction.

**Sophistication in the information model creates no obligation to tolerate complexity in the interface.**

There are two fundamentally different ways to simplify software. Semantic simplification removes distinctions from the information model. Interaction simplification makes those distinctions easier to express.

Mediant primarily pursues the latter.

**Simplicity is the absence of unnecessary friction, not the absence of meaningful distinctions.**

## 16. Respect the user's judgement

Mediant is responsible for interpreting the user's intentions consistently. The user is responsible for deciding whether those intentions make sense.

An unusual combination of meaningful properties is not necessarily an error. Mediant should prevent contradictions it cannot represent faithfully, while allowing combinations it can understand.

**The ability to express something does not constitute a recommendation to do so.**

## A test for design decisions

Before adding or changing something, ask:

- What concrete problem does this solve?
- What meaningful distinction would a new abstraction let someone express?
- What would become harder or impossible to express after a simplification?
- Does it improve orientation, reduce friction or protect the user's information?
- Does it introduce new decisions, obligations or distractions?
- Could someone use it without knowing Org syntax or the internal data model?
- Does it compose with existing functionality and preserve the user's source?
- Can its semantics be understood and edited safely, rather than merely evaluated?
- Could the same benefit be achieved with less complexity, including long-term maintenance?
- Is leaving things as they are a reasonable outcome?

These questions also apply to the development of Mediant itself. The project should not create unnecessary commitments in the name of managing commitments.

---

**Mediant — Peace of mind, not productivity points.**
