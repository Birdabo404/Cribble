/** Ready-made first prompts. Short enough to read at a glance, and each one
 *  gets a good answer out of any chat model without follow-up. */
export const STARTER_PROMPTS: readonly string[] = [
  'Explain how the internet works, narrated by a detective who has not slept in three days.',
  'Write a resignation letter from my 47 open browser tabs.',
  'Rank the planets by how well they would survive a group chat.',
  'Pitch me a startup that solves a problem nobody has. Include the pricing page.',
  'Give my houseplant a villain origin story in three short acts.',
  'Review my Monday morning as if it were a two-star restaurant.'
]

export function nextPromptIndex(index: number): number {
  return (index + 1) % STARTER_PROMPTS.length
}
