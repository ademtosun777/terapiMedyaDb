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

export type LeadDetail = 'sector' | 'budget' | 'timing' | 'pages' | 'languages'

/** The form sends codes. Names and options ([tr, en]) follow the quote form of the websites (QuoteDialog.astro). */
export const LEAD_DETAILS: Record<LeadDetail, { label: [string, string]; options: Record<string, [string, string]> }> = {
  sector: { label: ['Sektör', 'Sector'], options: {
    dental: ['Diş kliniği', 'Dental clinic'], clinic: ['Estetik / hekim / klinik', 'Aesthetic / medical'], tourism: ['Sağlık turizmi', 'Health tourism'],
    industry: ['Sanayi / üretim', 'Industry / manufacturing'], corporate: ['Kurumsal hizmet', 'Professional services'],
    retail: ['Perakende / e-ticaret', 'Retail / e-commerce'], other: ['Diğer', 'Other'],
  } },
  budget: { label: ['Bütçe', 'Budget'], options: {
    lt25k: ['25.000 ₺ altı', 'Under ₺25,000'], '25-75k': ['25.000 – 75.000 ₺', '₺25,000 – ₺75,000'], '75-200k': ['75.000 – 200.000 ₺', '₺75,000 – ₺200,000'],
    '200k+': ['200.000 ₺ üzeri', 'Over ₺200,000'], lt1k: ['1.000 $ altı', 'Under $1,000'], '1-3k': ['1.000 – 3.000 $', '$1,000 – $3,000'],
    '3-10k': ['3.000 – 10.000 $', '$3,000 – $10,000'], '10k+': ['10.000 $ üzeri', 'Over $10,000'], unknown: ['Belirsiz', 'Not decided'],
  } },
  timing: { label: ['Plan', 'Timing'], options: {
    asap: ['Hemen', 'As soon as possible'], month: ['1 ay içinde', 'Within a month'], quarter: ['1–3 ay içinde', 'In 1–3 months'],
    research: ['Sadece araştırıyor', 'Just researching'],
  } },
  pages: { label: ['Site', 'Website'], options: {
    landing: ['Tek sayfa / kampanya', 'Landing page'], small: ['5 sayfaya kadar', 'Up to 5 pages'], medium: ['5–15 sayfa', '5–15 pages'],
    large: ['15+ sayfa / blog', '15+ pages / blog'], shop: ['E-ticaret', 'E-commerce'],
  } },
  languages: { label: ['Dil', 'Languages'], options: {
    '1': ['Tek dil', 'One language'], '2': ['2 dil', 'Two languages'], '3+': ['3 ve üzeri dil', 'Three or more'],
  } },
}
export const LEAD_DETAIL_KEYS = Object.keys(LEAD_DETAILS) as LeadDetail[]
