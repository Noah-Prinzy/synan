-- 0039 — scrub per-registration encrypted answers on attendee erasure (roadmap fault 1).
--
-- Extends pii_vault.erase_attendee (0031) so erasing an attendee also nulls
-- public.registrations.answers_enc (the event-scoped custom registration answers).
-- SECURITY DEFINER + pinned search_path + existing grants preserved by CREATE OR REPLACE.

CREATE OR REPLACE FUNCTION pii_vault.erase_attendee(p_attendee_id uuid, p_actor_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pii_vault, pg_temp AS $$
DECLARE
  v_prev_scope text := current_setting('app.vault_scope', true);
  v_found boolean;
BEGIN
  PERFORM set_config('app.vault_scope', 'system', true);
  UPDATE pii_vault.attendees
     SET email = NULL, email_hash = NULL, full_name = NULL, phone = NULL, profile_jsonb = '{}'::jsonb,
         erased_at = coalesce(erased_at, now())
   WHERE id = p_attendee_id;
  v_found := FOUND;
  DELETE FROM pii_vault.pending_registrations WHERE attendee_id = p_attendee_id;
  UPDATE public.registrations SET answers_enc = NULL WHERE attendee_id = p_attendee_id AND answers_enc IS NOT NULL;
  PERFORM set_config('app.vault_scope', coalesce(v_prev_scope, ''), true);
  IF v_found THEN
    INSERT INTO public.audit_log (actor_id, action, target, meta_jsonb)
    VALUES (p_actor_id, 'attendee.erase', 'attendee:' || p_attendee_id, '{}'::jsonb);
  END IF;
  RETURN v_found;
END;
$$;
