import * as z from 'zod'

const MAX_EMAIL_LENGTH = 254

// The form's <input type="email"> uses this rule from the HTML spec, so the server agrees with it.
export const subscribeToNewsletterInputSchema = z.object({
  email: z
    .string()
    .trim()
    .max(MAX_EMAIL_LENGTH)
    .pipe(z.email({pattern: z.regexes.html5Email})),
})
