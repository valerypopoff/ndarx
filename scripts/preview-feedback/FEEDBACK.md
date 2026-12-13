# Windows preview feedback

Use this form even if installation failed. Mark unavailable observations
as unmeasured. Omit identifying details, file paths, raw logs and private
inputs. Review feedback.json before attaching it privately.

- Who ran the task (independent tester or maintainer) and Windows edition
- Candidate revision and archive hashes from feedback.json, or kit digest
  and failure stage if verification stopped early
- Node, npm, Windows build, actual backend and any relevant CPU differences

## Before the task

- What real application decision are you testing?
- What are the shapes, layout, dtype, output mode, repetitions and worker model?
- Which independent calculation gives your expected result and tolerance?
- What elapsed time and peak or growth in memory would be acceptable?

## After the task

- Which task steps worked and where did you stop?
- What did you observe compared with the reference? Give a safe example
  or an error magnitude. Did any repeat differ?
- What did the executing process or worker load? Include the sanitized
  showRuntime() details if they differ from the supplied exercise.
- What latency and memory did you observe? Give units, sampling method,
  repetitions and whether you forced garbage collection.
- What broke or felt confusing? Include impact, a minimal synthetic
  reproduction, expected and actual behavior and any workaround.
- Would you use ndarx again for this task? What would need to change?
