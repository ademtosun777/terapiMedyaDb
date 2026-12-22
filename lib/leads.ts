// Web sitelerinden (terapimedya.com, terapimedia.com) gelen teklif talepleri.
export type Lead = {
  id: number; created_at: string; site: string; lang: string | null; services: string[]
  pages: string | null; languages: string | null; sector: string | null; budget: string | null; timing: string | null
  name: string; phone: string; email: string | null; company: string | null; message: string | null
  page: string | null; source: string | null; utm: Record<string, string>; status: string; notes: string | null
  company_id: number | null
}

export const LEAD_SERVICE: Record<string, string> = {
  '360': '360° Dijital Pazarlama', web: 'Web sitesi', seo: 'SEO', geo: 'GEO', ads: 'Reklam',
  social: 'Sosyal medya', video: 'Video / Foto', identity: 'Kurumsal kimlik', other: 'Emin değil',
}

/** The request in one text, kept as the note of the new customer. */
export const leadSummary = (lead: Lead) => [
  `Web talebi (${lead.site}): ${lead.services.map(s => LEAD_SERVICE[s] ?? s).join(', ')}`, lead.message, lead.notes,
].filter(Boolean).join('\n')
