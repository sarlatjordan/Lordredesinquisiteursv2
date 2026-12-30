import { z } from 'zod'
import type { BlueprintOwner, BlueprintWithOwners, MemberBlueprint } from '@/types'

const MAX_BLUEPRINTS = 5000

export const BlueprintNameSchema = z
  .string()
  .trim()
  .min(1, 'Nom de plan vide')
  .max(200, 'Un nom de plan dépasse 200 caractères')

export const BlueprintNamesSchema = z
  .array(BlueprintNameSchema)
  .min(1, 'Aucun plan débloqué dans ce fichier')
  .max(MAX_BLUEPRINTS, `Fichier trop volumineux (${MAX_BLUEPRINTS} plans maximum)`)
  .transform((names) => [...new Set(names)])

const BlueprintFileSchema = z.object({
  blueprints: z.array(z.object({ name: z.string(), completed: z.boolean().optional() })),
})

export type ParsedBlueprintFile =
  | { success: true; names: string[] }
  | { success: false; error: string }

export function parseBlueprintFile(content: string): ParsedBlueprintFile {
  let json: unknown
  try {
    json = JSON.parse(content)
  } catch {
    return { success: false, error: "Ce fichier n'est pas un JSON valide." }
  }

  const file = BlueprintFileSchema.safeParse(json)
  if (!file.success) {
    return { success: false, error: 'Ce fichier ne contient pas de liste de blueprints.' }
  }

  const names = BlueprintNamesSchema.safeParse(
    file.data.blueprints.filter((b) => b.completed !== false).map((b) => b.name)
  )
  if (!names.success) return { success: false, error: names.error.issues[0].message }

  return { success: true, names: names.data }
}

interface PageResult<T> {
  data: T[] | null
  count: number | null
  error: { message: string } | null
}

// Supabase tronque chaque réponse à max_rows sans erreur : on lit jusqu'au total annoncé
export async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<{ rows: T[]; error: string | null }> {
  const rows: T[] = []
  for (;;) {
    const { data, count, error } = await fetchPage(rows.length, rows.length + 999)
    if (error) return { rows, error: error.message }
    rows.push(...(data ?? []))
    if (!data?.length || rows.length >= (count ?? 0)) return { rows, error: null }
  }
}

export function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

export function groupBlueprints(
  rows: Pick<MemberBlueprint, 'name' | 'profile_id'>[],
  owners: BlueprintOwner[],
): BlueprintWithOwners[] {
  const ownerById = new Map(owners.map((o) => [o.id, o]))
  const byName = new Map<string, BlueprintOwner[]>()

  for (const { name, profile_id } of rows) {
    const owner = ownerById.get(profile_id)
    if (!owner) continue
    const list = byName.get(name)
    if (list?.includes(owner)) continue
    if (list) list.push(owner)
    else byName.set(name, [owner])
  }

  return [...byName]
    .map(([name, list]) => ({
      name,
      owners: list.sort((a, b) =>
        (a.display_name ?? a.username).localeCompare(b.display_name ?? b.username, 'fr')
      ),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}
