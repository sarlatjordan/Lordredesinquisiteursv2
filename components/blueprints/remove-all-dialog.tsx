'use client'

import { useState, useTransition } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { removeAllMyBlueprints } from '@/actions/blueprints'

export function RemoveAllDialog({ count }: { count: number }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleOpenChange(value: boolean) {
    if (isPending) return
    setOpen(value)
    if (!value) setError(null)
  }

  function handleConfirm() {
    setError(null)
    startTransition(async () => {
      try {
        const result = await removeAllMyBlueprints()
        if (result.success) setOpen(false)
        else setError(result.error)
      } catch {
        setError('Le retrait a échoué. Vérifie ta connexion et réessaie.')
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Trash2 className="h-4 w-4" />
          Retirer mes plans
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Retirer tous mes plans ?</DialogTitle>
          <DialogDescription>
            {count > 1 ? `Tes ${count} plans seront retirés` : 'Ton plan sera retiré'} de la page.
            Ceux des autres membres ne changent pas. Pour les remettre, il faudra réimporter ton fichier.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={isPending}>
            Annuler
          </Button>
          <Button variant="destructive" onClick={handleConfirm} disabled={isPending} className="gap-2">
            {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Tout retirer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
