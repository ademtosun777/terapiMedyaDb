// Outgoing mail is written in Gmail (Google Workspace) from the company address, not the device's default mail app.
const SENDER = 'info@terapimedya.com'

/** Props for a link that opens a new Gmail message to `to` in a new tab, in the company account. */
export const mailLink = (to: string) => ({
  href: `https://mail.google.com/mail/?${new URLSearchParams({ authuser: SENDER, view: 'cm', fs: '1', to })}`,
  target: '_blank',
  rel: 'noopener noreferrer',
})
