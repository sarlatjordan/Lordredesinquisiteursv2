'use server'

import { revalidatePath } from 'next/cache'
import { getAuthWithPrivilege } from '@/lib/auth-helpers'
import { BlueprintNameSchema, BlueprintNamesSchema } from '@/lib/blueprints'
import type { ActionResult } from '@/types'

// Sous la limite max_rows (1000) de Supabase, sinon le nombre d'ajouts renvoyé serait tronqué
const BATCH_SIZE = 500

export async function importBlueprints(
  names: string[],
): Promise<ActionResult<{ added: number; skipped: number }>> {
  const parsed = BlueprintNamesSchema.safeParse(names)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }

  const { supabase, user, privilege } = await getAuthWithPrivilege()
  if (!user) return { success: false, error: 'Non authentifié' }
  if (privilege < 100) return { success: false, error: 'Aspirant requis' }

  let added = 0
  for (let i = 0; i < parsed.data.length; i += BATCH_SIZE) {
    const { data, error } = await supabase
      .from('member_blueprints')
      .upsert(
        parsed.data.slice(i, i + BATCH_SIZE).map((name) => ({ profile_id: user.id, name })),
        { onConflict: 'profile_id,name', ignoreDuplicates: true },
      )
      .select('name')
    if (error) {
      revalidatePath('/blueprints')
      return {
        success: false,
        error: added > 0
          ? `Import interrompu après ${added} ajout${added > 1 ? 's' : ''}, réimporte le fichier pour finir : ${error.message}`
          : error.message,
      }
    }
    added += data.length
  }

  revalidatePath('/blueprints')
  return { success: true, data: { added, skipped: parsed.data.length - added } }
}

export async function removeBlueprint(name: string): Promise<ActionResult> {
  const parsed = BlueprintNameSchema.safeParse(name)
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }

  const { supabase, user } = await getAuthWithPrivilege()
  if (!user) return { success: false, error: 'Non authentifié' }

  const { error } = await supabase
    .from('member_blueprints')
    .delete()
    .eq('profile_id', user.id)
    .eq('name', parsed.data)
  if (error) return { success: false, error: error.message }

  revalidatePath('/blueprints')
  return { success: true, data: undefined }
}

export async function removeAllMyBlueprints(): Promise<ActionResult> {
  const { supabase, user } = await getAuthWithPrivilege()
  if (!user) return { success: false, error: 'Non authentifié' }

  const { error } = await supabase.from('member_blueprints').delete().eq('profile_id', user.id)
  if (error) return { success: false, error: error.message }

  revalidatePath('/blueprints')
  return { success: true, data: undefined }
}
