/** web/src/lib/goalUi.ts — goal quick-starts and the words for each task and status. Pure. */

import type { GoalStatus, GoalTask, TaskKind } from './api';

export interface QuickStart {
  id: string;
  label: string;
  prompt: string;
}

/**
 * The two quick-starts. What each costs is NOT written here: the composer asks the Worker (POST /api/goals/preview), which prices a goal by the
 * same rule that charges it. test/milestone8.test.ts pins these prompts to 5 and 3 credits so a template can never promise the wrong price.
 */
export const QUICK_STARTS: readonly QuickStart[] = [
  { id: 'recipe-app', label: "Build a photo-parsing recipe app for my partner's website", prompt: "Build a photo-parsing recipe app for my partner's website" },
  { id: 'contractor-quotes', label: 'Compare 3 contractor quotes & draft negotiation reply', prompt: 'Compare 3 contractor quotes & draft negotiation reply' },
];

export const TASK_LABELS: Readonly<Record<TaskKind, string>> = {
  decompose: 'Plan the work',
  context_gather: 'Gather what we know',
  schema_gen: 'Design the data',
  code_gen: 'Write it',
  verify_bundle: 'Safety check',
  smoke_test: 'Test run',
  package_install: 'Prepare the install kit',
};

export const STATUS_LABELS: Readonly<Record<GoalStatus, string>> = {
  PLANNING: 'Planning',
  EXECUTING: 'Building',
  VERIFYING: 'Checking',
  AWAITING_APPROVAL: 'Ready for your review',
  COMPLETED: 'Done',
  DECLINED: 'Declined (credits refunded)',
  FAILED: 'Could not finish (credits refunded)',
  INSUFFICIENT_CREDITS: 'Waiting for credits',
};

/** The step the Workflow is on: the first task that is running, else the first pending one. */
export function currentTask(tasks: readonly GoalTask[]): GoalTask | null {
  return tasks.find((t) => t.status === 'RUNNING') ?? tasks.find((t) => t.status === 'PENDING') ?? null;
}

/** How many times the Workflow corrected its own work (each repair counts once on the code task). */
export const selfCorrections = (tasks: readonly GoalTask[]): number => tasks.find((t) => t.kind === 'code_gen')?.retries ?? 0;

export const isTerminalGoal = (status: GoalStatus): boolean => status === 'COMPLETED' || status === 'DECLINED' || status === 'FAILED';

/** Why a goal failed, in plain words. The credits are always refunded, so the message says so. */
export function failureText(code: string | null): string {
  switch (code) {
    case 'REPAIR_EXHAUSTED':
      return 'It could not pass its own safety checks after two corrections.';
    case 'G8_COST':
      return 'It would have gone over its spending limit, so it stopped.';
    case 'TOKEN_CLIFF':
      return 'The request was too large to process safely.';
    case 'PROMPT_QUARANTINED':
      return 'The request contained something that looked like a password or secret.';
    case 'G7_TAX_LANGUAGE':
      return 'It tried to say something about tax treatment, which we never do.';
    case 'REGATE_FAILED':
      return 'The app changed after you previewed it, so it was not published.';
    default:
      return 'Something went wrong on our side.';
  }
}
