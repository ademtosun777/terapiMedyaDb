// Outgoing mail is written in Gmail (Google Workspace) from the company address, not the device's default mail app.
const SENDER = 'info@terapimedya.com'

/**
 * Props for a link that opens a new Gmail message to `to` in a new tab, in the company account.
 * It goes through Google's account chooser: a direct Gmail link silently falls back to whichever other
 * Google account is signed in, while the chooser asks to sign in to the company account first.
 */
export const mailLink = (to: string) => {
  const compose = `https://mail.google.com/mail/?${new URLSearchParams({ authuser: SENDER, view: 'cm', fs: '1', to })}`
  return {
    href: `https://accounts.google.com/AccountChooser?${new URLSearchParams({ Email: SENDER, continue: compose })}`,
    target: '_blank',
    rel: 'noopener noreferrer',
  }
}
