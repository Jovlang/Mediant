# Mediant — Philosophy

Mediant is an orientation tool first. Its purpose is to help you understand what matters now, trust that nothing important has been forgotten, and get on with your life.

## 1. Orientation, not engagement

Opening Mediant should answer a few questions within seconds: What is approaching its deadline? What is happening today? What lies ahead? What can I do when I have time?

The agenda brings these answers together in a single, curated view. Placement, typography and colour communicate relevance without requiring navigation between separate lists. A rolling calendar reflects the present moment rather than imposing a fixed working week. Less immediately relevant material can be folded away without being lost.

Optimise the time from opening the app to mental orientation, not the amount of time spent in the app. A short, successful session is a desirable outcome.

## 2. Peace of mind, not productivity points

The purpose of an agenda is mental relief, not productivity as measured by the agenda itself.

Mediant should not reward task counts, streaks or arbitrary daily targets. Once such measures become targets, they can displace the goals they were meant to serve: a manifestation of Goodhart's law.

A good day may involve completing fifteen tasks, one task or none. It may involve deciding that several commitments are no longer worth keeping. The application is not in a position to judge.

In particular, SOMEDAY is a collection of possibilities, not a backlog. An interesting idea need not become a commitment. WAITING records matters that depend on something outside one's immediate control; it need not create a sense of personal failure.

Even accurate information has an attentional cost. Show counts, indicators and other metadata when they help the user make a decision, not merely because they are available.

## 3. GTD-native, not merely GTD-compatible

A GTD-compatible application provides general-purpose tools with which the user can construct a GTD workflow. A GTD-native application understands the relevant distinctions as part of its own model.

For example, a GTD-compatible task manager may represent WAITING and SOMEDAY through tags, require custom filtered lists to separate them from active commitments, and rely on the user to keep those tags mutually exclusive. If the model provides only one date field, the user must choose whether it represents a scheduled date or a deadline; both cannot be represented independently as structured data. These conventions can work, but their meaning is maintained by the user rather than understood by the software.

Mediant draws on Getting Things Done (GTD). Its distinctions between tasks, next actions, waiting items, possibilities, scheduled dates and deadlines are built into the model rather than assembled from tags, filters and private conventions. Task state and tags serve different purposes: a task has one state, while tags can describe multiple contexts. The agenda uses these semantics directly, without requiring the user to construct a separate workflow.

Being GTD-native does not mean enforcing every GTD practice. It means making the relevant distinctions available without making their configuration the user's responsibility.

A scheduled date expresses when something is intended to happen; a deadline expresses when it must be done. These are independent of task state. An event need not be a task at all.

The user should not have to perform a formal clarification ritual every time a thought occurs. Capture may begin with ordinary prose. A heading can acquire a task state or timestamp when it becomes useful. Additional metadata should be optional and serve a concrete purpose.

GTD should be an underlying grammar for expressing commitments, not an administrative procedure imposed on the user.

## 4. Documents before task objects

Life is not composed exclusively of discrete, actionable tasks.

"I have a ticket to the Christmas concert" is a perfectly good agenda entry. It is information about one's life, not an object to be managed or checked off.

In Mediant, actions, events and deadlines can arise naturally in documents alongside reflections, project descriptions, plans and other context. A three-page exploration can contain a single SOMEDAY heading without requiring a separate task-management workflow.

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

Support for additional syntax, metadata or calendar semantics should be motivated by actual use cases or a demonstrable reduction in maintenance. Theoretical completeness is not, by itself, sufficient justification. Unsupported constructs should be preserved where possible, and limitations should be documented.

Apply the same principle to architecture. Replacing a working subsystem is justified by a concrete improvement, not by technological uniformity. Assess the total complexity removed and introduced, including compatibility, testing and deployment.

Interesting experiments and possible features belong in [SOMEDAY.md](SOMEDAY.md) until there is a reason to pursue them. An idea can be worth preserving without being worth implementing.

## A test for design decisions

Before adding or changing something, ask:

- What concrete problem does this solve?
- Does it improve orientation, reduce friction or protect the user's information?
- Does it introduce new decisions, obligations or distractions?
- Could the same benefit be achieved with less complexity?
- Is leaving things as they are a reasonable outcome?

These questions also apply to the development of Mediant itself. The project should not create unnecessary commitments in the name of managing commitments.

---

**Mediant — Peace of mind, not productivity points.**
