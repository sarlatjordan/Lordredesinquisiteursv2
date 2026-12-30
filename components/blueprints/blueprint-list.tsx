'use client'

import { useDeferredValue, useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { ScrollText, Search, Trash2 } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { removeBlueprint } from '@/actions/blueprints'
import { normalizeSearch } from '@/lib/blueprints'
import { getInitials } from '@/lib/utils'
import type { BlueprintWithOwners } from '@/types'

const PAGE_SIZE = 100

interface BlueprintListProps {
  blueprints: BlueprintWithOwners[]
  currentUserId: string
}

export function BlueprintList({ blueprints, currentUserId }: BlueprintListProps) {
  const [query, setQuery] = useState('')
  const [mineOnly, setMineOnly] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const deferredQuery = useDeferredValue(query)

  const filtered = useMemo(() => {
    const search = normalizeSearch(deferredQuery)
    return blueprints.filter(
      (b) =>
        (!mineOnly || b.owners.some((o) => o.id === currentUserId)) &&
        normalizeSearch(b.name).includes(search)
    )
  }, [blueprints, deferredQuery, mineOnly, currentUserId])

  function handleRemove(name: string) {
    setError(null)
    startTransition(async () => {
      try {
        const result = await removeBlueprint(name)
        if (!result.success) setError(result.error)
      } catch {
        setError('Le retrait a échoué. Vérifie ta connexion et réessaie.')
      }
    })
  }

  if (blueprints.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <ScrollText className="h-10 w-10 text-muted-foreground/40" />
        <p className="text-muted-foreground">Aucun plan enregistré. Importe les tiens pour commencer.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative w-full sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setLimit(PAGE_SIZE) }}
            placeholder="Rechercher un plan…"
            aria-label="Rechercher un plan"
            className="pl-9"
          />
        </div>
        <Button
          variant={mineOnly ? 'default' : 'outline'}
          size="sm"
          aria-pressed={mineOnly}
          onClick={() => { setMineOnly((v) => !v); setLimit(PAGE_SIZE) }}
        >
          Mes plans
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">Aucun plan trouvé.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {filtered.slice(0, limit).map((b) => (
            <li key={b.name} className="flex items-center gap-3 px-4 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-medium text-foreground break-words">{b.name}</p>
                <div className="flex flex-wrap gap-1.5 sm:max-w-[60%] sm:justify-end">
                  {b.owners.map((o) => {
                    const label = o.display_name ?? o.username
                    return (
                      <Link
                        key={o.id}
                        href={`/membres/${o.username}`}
                        prefetch={false}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border py-0.5 pl-0.5 pr-2.5 text-xs text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground"
                      >
                        <Avatar className="h-5 w-5">
                          <AvatarImage src={o.avatar_url ?? undefined} alt="" />
                          <AvatarFallback className="text-[9px]">{getInitials(label)}</AvatarFallback>
                        </Avatar>
                        {label}
                      </Link>
                    )
                  })}
                </div>
              </div>
              {b.owners.some((o) => o.id === currentUserId) && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                  aria-label={`Retirer ${b.name} de mes plans`}
                  title="Retirer de mes plans"
                  disabled={isPending}
                  onClick={() => handleRemove(b.name)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {filtered.length > limit && (
        <div className="text-center">
          <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
            Afficher plus ({filtered.length - limit} restants)
          </Button>
        </div>
      )}
    </div>
  )
}
