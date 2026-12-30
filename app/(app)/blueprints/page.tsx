import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { fetchAllRows, groupBlueprints } from '@/lib/blueprints'
import { BlueprintList } from '@/components/blueprints/blueprint-list'
import { ImportBlueprintsDialog } from '@/components/blueprints/import-blueprints-dialog'
import { RemoveAllDialog } from '@/components/blueprints/remove-all-dialog'

export const metadata: Metadata = { title: 'Blueprints' }
export const dynamic = 'force-dynamic'

export default async function BlueprintsPage() {
  const supabase = await createClient()

  const [{ data: { user } }, { rows, error: rowsError }, { data: owners, error: ownersError }] =
    await Promise.all([
      supabase.auth.getUser(),
      fetchAllRows((from, to) =>
        supabase
          .from('member_blueprints')
          .select('name, profile_id', { count: 'exact' })
          .order('name')
          .order('profile_id')
          .range(from, to)
      ),
      supabase.from('profiles').select('id, username, display_name, avatar_url').eq('is_active', true),
    ])

  const error = rowsError ?? ownersError?.message ?? null
  const blueprints = groupBlueprints(rows, owners ?? [])
  const myCount = rows.filter((r) => r.profile_id === user?.id).length

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold text-foreground">Blueprints</h2>
          {!error && (
            <p className="text-sm text-muted-foreground mt-1">
              {blueprints.length} plan{blueprints.length > 1 ? 's' : ''} dans la corpo, dont {myCount} à toi
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {!error && myCount > 0 && <RemoveAllDialog count={myCount} />}
          <ImportBlueprintsDialog />
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Impossible de charger les plans : {error}
        </div>
      ) : (
        <BlueprintList blueprints={blueprints} currentUserId={user?.id ?? ''} />
      )}
    </div>
  )
}
