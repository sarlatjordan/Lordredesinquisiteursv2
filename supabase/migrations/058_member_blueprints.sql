-- FEAT-52 : Plans de fabrication (blueprints) possédés par chaque membre
CREATE TABLE public.member_blueprints (
  profile_id UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name       TEXT        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200 AND name = btrim(name)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (profile_id, name)
);

CREATE INDEX member_blueprints_name_idx ON public.member_blueprints (name, profile_id);

ALTER TABLE public.member_blueprints ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON public.member_blueprints TO authenticated;

-- Lecture : Aspirant+, et toujours ses propres plans (un DELETE n'atteint que les lignes lisibles,
-- sinon un membre rétrogradé ne pourrait plus retirer les siens)
CREATE POLICY "member_blueprints_select" ON public.member_blueprints
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR get_my_privilege() >= 100);

-- Écriture : Aspirant+, uniquement ses propres plans
CREATE POLICY "member_blueprints_insert" ON public.member_blueprints
  FOR INSERT TO authenticated
  WITH CHECK (profile_id = auth.uid() AND get_my_privilege() >= 100);

CREATE POLICY "member_blueprints_delete" ON public.member_blueprints
  FOR DELETE TO authenticated
  USING (profile_id = auth.uid());

INSERT INTO public.page_access_rules (path, label, min_privilege) VALUES
  ('/blueprints', 'Blueprints', 100)
ON CONFLICT (path) DO NOTHING;
