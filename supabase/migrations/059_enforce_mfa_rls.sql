-- ============================================================
-- Migration 059 : MFA exigé côté base
-- Un compte avec un facteur TOTP vérifié n'accède à rien tant que sa session
-- n'est pas en AAL2, ou ouverte depuis un appareil mémorisé.
-- Les comptes sans MFA ne sont pas concernés.
--
-- À appliquer APRÈS le déploiement du code associé : l'ancien AccessGate
-- masquerait la page /mfa.
--
-- Retour arrière immédiat :
--   CREATE OR REPLACE FUNCTION public.mfa_satisfied()
--     RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE
--     SET search_path = '' AS 'SELECT true';
-- ============================================================

-- Appareils mémorisés : le cookie contient un jeton aléatoire, la base son empreinte.
-- Les lignes antérieures (cookie signé) n'ont pas d'empreinte et ne valent plus rien.
ALTER TABLE public.trusted_devices ADD COLUMN IF NOT EXISTS token_hash TEXT UNIQUE;
DELETE FROM public.trusted_devices WHERE token_hash IS NULL;
ALTER TABLE public.trusted_devices ALTER COLUMN token_hash SET NOT NULL;

-- Mémoriser un appareil exige d'avoir saisi le code dans cette session
DROP POLICY IF EXISTS "trusted_devices_insert_own" ON public.trusted_devices;
CREATE POLICY "trusted_devices_insert_own" ON public.trusted_devices
  FOR INSERT TO authenticated
  WITH CHECK (profile_id = auth.uid() AND auth.jwt() ->> 'aal' = 'aal2');

-- Écrite uniquement par trust_current_session() : aucune policy permissive
CREATE TABLE IF NOT EXISTS public.mfa_trusted_sessions (
  session_id  UUID        PRIMARY KEY,
  device_id   UUID        NOT NULL REFERENCES public.trusted_devices(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfa_trusted_sessions_device_idx ON public.mfa_trusted_sessions (device_id);
ALTER TABLE public.mfa_trusted_sessions ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.trust_current_session(p_token TEXT)
  RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = '' AS $$
DECLARE
  v_session UUID := (auth.jwt() ->> 'session_id')::UUID;
  v_device  UUID;
BEGIN
  SELECT id INTO v_device
    FROM public.trusted_devices
   WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
     AND profile_id = auth.uid()
     AND expires_at > now();

  IF v_device IS NULL OR v_session IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.mfa_trusted_sessions (session_id, device_id)
  VALUES (v_session, v_device)
  ON CONFLICT (session_id) DO UPDATE SET device_id = EXCLUDED.device_id
    WHERE public.mfa_trusted_sessions.device_id <> EXCLUDED.device_id;
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.trust_current_session(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trust_current_session(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.mfa_satisfied()
  RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE
  SET search_path = '' AS $$
    SELECT COALESCE(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      OR NOT EXISTS (
        SELECT 1 FROM auth.mfa_factors
        WHERE user_id = auth.uid() AND status = 'verified'
      )
      OR EXISTS (
        SELECT 1
        FROM public.mfa_trusted_sessions s
        JOIN public.trusted_devices d ON d.id = s.device_id
        WHERE s.session_id = (auth.jwt() ->> 'session_id')::UUID
          AND d.profile_id = auth.uid()
          AND d.expires_at > now()
      );
  $$;

REVOKE EXECUTE ON FUNCTION public.mfa_satisfied() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mfa_satisfied() TO authenticated, service_role;

-- Échoue ici, avant toute policy, si auth.mfa_factors n'est pas lisible :
-- sinon chaque requête du site tomberait en erreur.
DO $$ BEGIN PERFORM public.mfa_satisfied(); END $$;

-- RESTRICTIVE : s'ajoute (AND) aux policies existantes sans les modifier.
-- (SELECT …) évalue le contrôle une fois par requête et non par ligne, sauf sur
-- profiles : sa policy UPDATE relit profiles, un sous-SELECT y déclenche 42P17.
DO $$
DECLARE
  t     RECORD;
  v_chk TEXT;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND rowsecurity LOOP
    v_chk := CASE WHEN t.tablename = 'profiles'
      THEN 'public.mfa_satisfied()' ELSE '(SELECT public.mfa_satisfied())' END;
    EXECUTE format('DROP POLICY IF EXISTS "mfa_required" ON public.%I', t.tablename);
    EXECUTE format(
      'CREATE POLICY "mfa_required" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
         USING (%s) WITH CHECK (%s)',
      t.tablename, v_chk, v_chk
    );
  END LOOP;
END $$;

DROP POLICY IF EXISTS "mfa_required" ON storage.objects;
CREATE POLICY "mfa_required" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()));

-- Les fonctions SECURITY DEFINER contournent les RLS : le contrôle doit être dedans
CREATE OR REPLACE FUNCTION public.get_my_privilege()
  RETURNS INTEGER LANGUAGE SQL SECURITY DEFINER STABLE
  SET search_path = public AS $$
    SELECT CASE
      WHEN NOT public.mfa_satisfied()  THEN 0
      WHEN role = 'visiteur'           THEN 50
      WHEN role = 'aspirant'           THEN 100
      WHEN role = 'consacre'           THEN 150
      WHEN role = 'gardien'            THEN 300
      WHEN role = 'inquisiteur'        THEN 400
      WHEN role = 'maitre_inquisiteur' THEN 600
      WHEN role = 'sage'               THEN 1000
      ELSE 0
    END
    FROM public.profiles WHERE id = auth.uid();
  $$;

CREATE OR REPLACE FUNCTION public.get_member_points_totals()
  RETURNS TABLE(profile_id UUID, total_points BIGINT)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public AS $$
    SELECT mp.profile_id, SUM(mp.points)::BIGINT AS total_points
    FROM public.member_points mp
    WHERE (SELECT public.mfa_satisfied())
    GROUP BY mp.profile_id
  $$;

-- Mêmes corps que la migration 026, avec le contrôle Gardien des Server Actions
CREATE OR REPLACE FUNCTION public.try_reserve_inventory(
  p_item_id      UUID,
  p_quantity     INTEGER,
  p_operation_id UUID,
  p_member_id    UUID,
  p_notes        TEXT DEFAULT 'Réservation opération'
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_available  INTEGER;
  v_reserved   INTEGER;
  v_tx_id      UUID;
BEGIN
  IF COALESCE(public.get_my_privilege(), 0) < 300 THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;

  SELECT quantity - reserved_quantity, reserved_quantity
    INTO v_available, v_reserved
    FROM inventory_stock
   WHERE item_id = p_item_id
     FOR UPDATE;

  IF NOT FOUND OR v_available < p_quantity THEN
    RETURN jsonb_build_object('reserved', false, 'transaction_id', null);
  END IF;

  INSERT INTO inventory_transactions (item_id, type, quantity, member_id, operation_id, status, notes)
  VALUES (p_item_id, 'reservation', p_quantity, p_member_id, p_operation_id, 'direct', p_notes)
  RETURNING id INTO v_tx_id;

  UPDATE inventory_stock
     SET reserved_quantity = v_reserved + p_quantity,
         updated_at        = now(),
         updated_by        = p_member_id
   WHERE item_id = p_item_id;

  RETURN jsonb_build_object('reserved', true, 'transaction_id', v_tx_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_inventory_transaction(
  p_transaction_id UUID,
  p_approved_by    UUID
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx    RECORD;
  v_avail INTEGER;
BEGIN
  IF COALESCE(public.get_my_privilege(), 0) < 300 THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_tx
    FROM inventory_transactions
   WHERE id = p_transaction_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Transaction introuvable');
  END IF;

  IF v_tx.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Transaction déjà traitée');
  END IF;

  IF v_tx.type = 'withdrawal' THEN
    SELECT quantity - reserved_quantity INTO v_avail
      FROM inventory_stock
     WHERE item_id = v_tx.item_id
       FOR UPDATE;

    IF v_avail < v_tx.quantity THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', format('Stock disponible insuffisant (%s dispo.)', v_avail)
      );
    END IF;

    UPDATE inventory_stock
       SET quantity   = quantity - v_tx.quantity,
           updated_at = now(),
           updated_by = p_approved_by
     WHERE item_id = v_tx.item_id;

  ELSIF v_tx.type = 'deposit' THEN
    UPDATE inventory_stock
       SET quantity   = quantity + v_tx.quantity,
           updated_at = now(),
           updated_by = p_approved_by
     WHERE item_id = v_tx.item_id;

  ELSE
    RETURN jsonb_build_object('success', false, 'error', 'Type de transaction non géré');
  END IF;

  UPDATE inventory_transactions
     SET status      = 'approved',
         approved_by = p_approved_by,
         approved_at = now()
   WHERE id = p_transaction_id;

  RETURN jsonb_build_object('success', true, 'error', null);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_member_points_totals() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.try_reserve_inventory(UUID, INTEGER, UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.approve_inventory_transaction(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_points_totals() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.try_reserve_inventory(UUID, INTEGER, UUID, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_inventory_transaction(UUID, UUID) TO authenticated, service_role;
