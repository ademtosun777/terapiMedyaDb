'use client'

import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Button, Modal, Notice } from '@/components/ui'
import { useLang } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/client'

export function DeleteAdSpendButton({ subscriptionId, period, label, onDeleted }: {
  subscriptionId: number; period: string; label: string; onDeleted: () => void
}) {
  const { tx } = useLang()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = tx('Yönetilen bütçeyi sil', 'Delete managed budget')

  return <>
    <button type="button" title={title} aria-label={title} onClick={() => { setOpen(true); setError('') }}
      className="inline-flex rounded-lg p-2 text-muted hover:bg-red-50 hover:text-red-700">
      <Trash2 size={15} />
    </button>
    {open && <Modal title={title} onClose={() => { if (!busy) setOpen(false) }}
      footer={<>
        <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button variant="danger" disabled={busy} onClick={async () => {
          setBusy(true)
          setError('')
          const { error } = await createClient().rpc('delete_ad_spend_entry', { p_subscription: subscriptionId, p_period: period })
          setBusy(false)
          if (error) { setError(error.message); return }
          setOpen(false)
          onDeleted()
        }}>{tx('Sil', 'Delete')}</Button>
      </>}>
      <p className="text-sm">{tx(`${label} için bu dönemin bütçe kaydı silinsin mi?`, `Delete this period’s budget for ${label}?`)}</p>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>}
  </>
}
