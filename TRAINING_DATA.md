Read this file completely before doing anything. Read CODER_MEMORY.md too. This file is the training-capture protocol. Every session, you capture two training rows — the diagnostician row (the operator's prompt and the diagnosis it contains) and the implementer row (your work) — and you write the raw evidence files. The rows go to /home/metropolis3/Documents/PROJECTS/LLM_TRAINING_DATA/trajectories.jsonl, appended indefinitely. The raw evidence files go to /home/metropolis3/Documents/PROJECTS/LLM_TRAINING_DATA/sessions/<id>/. The operator updates the verification after reviewing your report.

1. The capture in one paragraph
The operator pastes you a prompt that contains the diagnostician's diagnosis: the class name, the design gap, the class table, the class fix, the architecture question, the instruction. You record that text as the diagnostician row. You do your work (the class table, the failing test, the fix, the passing test, the suite, the report, the counter output, the architecture question and the operator's answer) and record it as the implementer row. Both rows go to trajectories.jsonl, appended. The raw evidence files (the instruction, the diagnosis, the diff, the tests, the commands, the failing and passing outputs, the suite summary, the report, the counter output, the architecture question, the status) go to sessions/<id>/. The verification field is pending when you write the row; the operator updates it to accepted or rejected after reviewing the report.

2. Where the rows and the raw files go
The JSONL file: /home/metropolis3/Documents/PROJECTS/LLM_TRAINING_DATA/trajectories.jsonl

One JSON object per line, appended. Two lines per session: the diagnostician row and the implementer row. The file accumulates indefinitely.

If the folder does not exist, create it: mkdir -p /home/metropolis3/Documents/PROJECTS/LLM_TRAINING_DATA/sessions/<id>.

If the JSONL file does not exist, create it.

Do not overwrite the file. Append to it.

The raw evidence files: /home/metropolis3/Documents/PROJECTS/LLM_TRAINING_DATA/sessions/<id>/

The per-session raw files: instruction.md, diagnosis.md, diff.patch, tests.md, commands.md, failing-output.txt, passing-output.txt, suite-summary.txt, report.md, counter-output.txt, architecture-question.md, status.json.

The raw files are the evidence; the JSONL rows are the structured data. The rows reference the raw files.

The session ID <id> is given by the operator in the prompt (e.g., batch-2026-12-16-001). The two rows have the IDs <id>-diagnostician and <id>-implementer.

3. The diagnostician row
When to write it: at the start of the session, before any code.

What it is: the operator's prompt and the diagnosis it contains, structured.

json
{
  "id": "<id>-diagnostician",
  "session_id": "<id>",
  "role": "diagnostician",
  "captured_at": "<ISO timestamp>",
  "input": {
    "operator_prompt": "<the full prompt the operator pasted, verbatim>",
    "context": {
      "coder_memory_version": "<the CODER_MEMORY.md commit or hash>",
      "agents_md_version": "<the AGENTS.md commit or hash>",
      "fix_ledger_version": "<the FIX_LEDGER.md commit or hash, if it exists>",
      "git_state": "<the branch, the dirty files, the last commit>"
    }
  },
  "output": {
    "class_name": "<the class name from the prompt>",
    "design_gap": "<the design gap from the prompt>",
    "class_table": "<the class table from the prompt>",
    "class_fix": "<the class fix from the prompt>",
    "architecture_question": "<the architecture question from the prompt>",
    "instruction": "<the instruction from the prompt>"
  },
  "verification": {
    "class_table_passed": true,
    "suite_passed": true,
    "report_items": 13,
    "operator_decision": "pending",
    "verified_at": "<ISO timestamp>"
  }
}
How you fill it:

operator_prompt: the exact text the operator pasted, verbatim. Do not paraphrase. Do not summarize.

context: the repository state at the start of the session. The CODER_MEMORY.md version (the commit or the hash), the AGENTS.md version, the FIX_LEDGER.md version (if it exists), the git state (the branch, the dirty files, the last commit).

output: the diagnosis parts of the prompt — the class name, the design gap, the class table, the class fix, the architecture question, the instruction. Copy them from the prompt. Do not add. Do not invent.

verification: pending when you write the row. The operator updates it.

Write the raw evidence files:

sessions/<id>/instruction.md — the instruction from the prompt.

sessions/<id>/diagnosis.md — the diagnosis from the prompt (the class name, the design gap, the class table, the class fix, the architecture question, the instruction).

Append the row (one line) to trajectories.jsonl.

4. The implementer row
When to write it: at the end of the session, after the fix, the class table pass, and the suite.

What it is: your work, structured.

json
{
  "id": "<id>-implementer",
  "session_id": "<id>",
  "role": "implementer",
  "captured_at": "<ISO timestamp>",
  "input": {
    "instruction": "<the instruction from the prompt>",
    "diagnosis": "<the diagnosis from the prompt>",
    "context": {
      "coder_memory_version": "<the CODER_MEMORY.md commit or hash>",
      "agents_md_version": "<the AGENTS.md commit or hash>",
      "fix_ledger_version": "<the FIX_LEDGER.md commit or hash, if it exists>",
      "git_state": "<the branch, the dirty files, the last commit>"
    }
  },
  "output": {
    "diff": "<the code diff, or the path sessions/<id>/diff.patch>",
    "tests": "<the tests you wrote, or the path sessions/<id>/tests.md>",
    "commands": "<the commands you ran, or the path sessions/<id>/commands.md>",
    "failing_output": "<the failing test output, or the path sessions/<id>/failing-output.txt>",
    "passing_output": "<the passing test output, or the path sessions/<id>/passing-output.txt>",
    "suite_summary": "<the full suite summary line, or the path sessions/<id>/suite-summary.txt>",
    "report": "<your report: the 13 items, or the path sessions/<id>/report.md>",
    "counter_output": "<the mechanism counter output, or the path sessions/<id>/counter-output.txt>",
    "architecture_question_answered": "<the architecture question and the operator's answer, or the path sessions/<id>/architecture-question.md>"
  },
  "verification": {
    "class_table_passed": true,
    "suite_passed": true,
    "report_items": 13,
    "operator_decision": "pending",
    "verified_at": "<ISO timestamp>"
  }
}
How you fill it:

input: the instruction, the diagnosis, the context. Copy from the prompt and the repository state.

output: your work. The actual diff, the actual tests, the actual commands, the actual outputs, the actual report, the actual counter output, the actual architecture question and the operator's answer. Paste the evidence. Do not summarize. Do not paraphrase.

verification: pending when you write the row. The operator updates it.

Write the raw evidence files:

sessions/<id>/diff.patch — the code diff (git diff > sessions/<id>/diff.patch, or the commit's diff).

sessions/<id>/tests.md — the tests you wrote (the failing class-table test and the passing test; the file paths and the content).

sessions/<id>/commands.md — the commands you ran (the test commands, the suite command, the git commands).

sessions/<id>/failing-output.txt — the exact failing test output (the class table's failure before the fix).

sessions/<id>/passing-output.txt — the exact passing test output (the class table after the fix).

sessions/<id>/suite-summary.txt — the exact suite summary line (# tests N, # pass N, # fail 0).

sessions/<id>/report.md — your report (the 13 items).

sessions/<id>/counter-output.txt — the mechanism counter output.

sessions/<id>/architecture-question.md — the architecture question and the operator's answer.

sessions/<id>/status.json — the status: {"id": "<id>", "session_started": "...", "session_ended": "...", "fixes": N, "class_tables_passed": N, "suite_passed": true|false, "report_items": N, "operator_decision": "pending"|"accepted"|"rejected"}.

Append the row (one line) to trajectories.jsonl.

5. The order of the capture
At the start of the session (before any code):

Read CODER_MEMORY.md completely.

Read TRAINING_DATA.md completely (this file).

Confirm you have read both files, state the three parts of the architecture question from CODER_MEMORY.md section 6.5, and list the ten items in section 7.

Write the raw diagnostician files (sessions/<id>/instruction.md, sessions/<id>/diagnosis.md).

Write the diagnostician row and append it to trajectories.jsonl.

During the session:

Follow the batch instruction (the class table, the failing test, the fix, the passing test, the suite, the report).

At the end of the session (after the fix, the class table pass, the suite):

Write the raw implementer files (sessions/<id>/diff.patch, tests.md, commands.md, failing-output.txt, passing-output.txt, suite-summary.txt, report.md, counter-output.txt, architecture-question.md, status.json).

Write the implementer row and append it to trajectories.jsonl.

6. The verification update
The verification field is pending when you write the row. The operator updates it after reviewing your report: operator_decision becomes accepted or rejected, with the verified_at timestamp and the reason. The coder does not update the verification. If the operator rejects, the rejected row is the negative data; the corrected row (the next session's row, or the same session's row after the correction) is the preference pair.

7. The capture rules
Do not skip the diagnostician row. It is the operator's prompt and the diagnosis it contains. It is the diagnostician's training data. Write it at the start of the session, before any code.

Do not skip the implementer row. It is your work. It is the implementer's training data. Write it at the end of the session, after the fix, the class table pass, and the suite.

Do not overwrite trajectories.jsonl. Append to it. One JSON object per line. Two lines per session (the diagnostician row and the implementer row).

Do not invent the diagnosis. The output fields of the diagnostician row are the text from the operator's prompt. Copy it. Do not paraphrase. Do not add.

Do not summarize your work. The output fields of the implementer row are the actual diff, the actual tests, the actual outputs, the actual report. Paste the evidence. Do not summarize.

The verification is pending when you write the row. The operator updates it to accepted or rejected.

The session ID is the one the operator gives you in the prompt. If the prompt does not give a session ID, use session-<date>-<timestamp> and tell the operator.

Write the raw evidence files to sessions/<id>/. The raw files are the evidence; the JSONL rows are the structured data. The rows reference the raw files.

If the folder does not exist, create it. mkdir -p /home/metropolis3/Documents/PROJECTS/LLM_TRAINING_DATA/sessions/<id>.

If the JSONL file does not exist, create it.

8. The file grows indefinitely
/home/metropolis3/Documents/PROJECTS/LLM_TRAINING_DATA/trajectories.jsonl is the training dataset. It grows with every session. The two rows per session are the diagnostician data (the operator's prompt and the diagnosis) and the implementer data (your work). The verification labels are the operator's decisions. The file is the training data for the later model training: the SFT on the accepted rows, the preference tuning on the rejected-and-corrected pairs, the negative data on the rejected rows.

Do not delete the file. Do not overwrite the file. Append.

