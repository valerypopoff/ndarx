# Developer feedback for ndarx 0.1.0-beta.1

Share a reviewed copy privately. Leave out company and project names,
source, customer data, file paths, credentials, raw logs and private inputs.
Use “unmeasured” where appropriate. A failure report is useful.

1. Did you personally try this in an existing project? Describe its purpose,
   your role and the calculation you wanted to replace.
2. Paste the check JSON if available. Otherwise give the OS, architecture,
   Node and npm versions, intended backend and first failing step.
3. What did you use before? Describe the data shape, dtype, workload size,
   expected result and tolerance. Did results and project tests agree?
4. What happened after invalid input? Did the next valid request work?
5. How long to the first useful output? Where did setup, docs, API names,
   types or data copies cost the most effort?
6. If measured, give comparable end-to-end timing and peak memory for
   both implementations, plus how you measured them.
7. Would you keep ndarx? What single change would most affect that decision?
8. For a defect, give minimal synthetic steps, expected and observed behavior
   and whether it blocks adoption. May we follow up privately?
