'use client'

import { useState, useTransition } from 'react'
import { AlertCircle, CheckCircle, Loader2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { importBlueprints } from '@/actions/blueprints'
import { parseBlueprintFile } from '@/lib/blueprints'

type ImportStatus = { type: 'success' | 'error'; message: string }

export function ImportBlueprintsDialog() {
  const [open, setOpen] = useState(false)
  const [names, setNames] = useState<string[]>([])
  const [status, setStatus] = useState<ImportStatus | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleOpenChange(value: boolean) {
    if (isPending) return
    setOpen(value)
    if (!value) {
      setNames([])
      setStatus(null)
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target
    const file = input.files?.[0]
    setNames([])
    setStatus(null)
    if (!file) return
    try {
      const parsed = parseBlueprintFile(await file.text())
      if (input.files?.[0] !== file) return
      if (parsed.success) setNames(parsed.names)
      else setStatus({ type: 'error', message: parsed.error })
    } catch {
      if (input.files?.[0] !== file) return
      setStatus({ type: 'error', message: 'Impossible de lire ce fichier.' })
    }
  }

  // Sans remise à zéro, rechoisir le même fichier corrigé ne déclenche pas onChange
  function handleFileClick(e: React.MouseEvent<HTMLInputElement>) {
    e.currentTarget.value = ''
    setNames([])
    setStatus(null)
  }

  function handleImport() {
    setStatus(null)
    startTransition(async () => {
      try {
        const result = await importBlueprints(names)
        if (!result.success) {
          setStatus({ type: 'error', message: result.error })
          return
        }
        const { added, skipped } = result.data
        setNames([])
        setStatus({
          type: 'success',
          message:
            `${added} plan${added > 1 ? 's' : ''} ajouté${added > 1 ? 's' : ''}` +
            (skipped > 0 ? `, ${skipped} déjà présent${skipped > 1 ? 's' : ''}` : '') +
            '.',
        })
      } catch {
        setStatus({ type: 'error', message: "L'import a échoué. Vérifie ta connexion et réessaie." })
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5">
          <Upload className="h-4 w-4" />
          Importer mes plans
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Importer mes plans</DialogTitle>
          <DialogDescription>
            Choisis le fichier blueprints.json créé par l&apos;outil de la corpo ou exporté depuis Smart Citizen.
            Tes plans déjà enregistrés sont conservés.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="blueprints-file">Fichier JSON</Label>
            <Input
              id="blueprints-file"
              type="file"
              accept=".json,application/json"
              disabled={isPending}
              onClick={handleFileClick}
              onChange={handleFileChange}
            />
          </div>

          {status && (
            <div
              role={status.type === 'error' ? 'alert' : 'status'}
              className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
                status.type === 'error'
                  ? 'border-destructive/30 bg-destructive/10 text-destructive'
                  : 'border-green-500/30 bg-green-500/10 text-green-400'
              }`}
            >
              {status.type === 'error'
                ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                : <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" />}
              {status.message}
            </div>
          )}

          <Button onClick={handleImport} disabled={isPending || names.length === 0} className="w-full gap-2">
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {isPending
              ? 'Import en cours…'
              : names.length > 0
                ? `Importer ${names.length} plan${names.length > 1 ? 's' : ''}`
                : 'Importer'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
