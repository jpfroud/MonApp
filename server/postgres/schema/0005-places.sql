-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
-- Jusqu’à 64 pods sur la même base (lot 44, étape D8). Combien servent vraiment se règle, sans autre étape : MONAPP_PODS_MAX.
ALTER TABLE cv_pods DROP CONSTRAINT cv_pods_seat_check, ADD CONSTRAINT cv_pods_seat_check CHECK (seat BETWEEN 1 AND 64);
INSERT INTO cv_meta (slot) SELECT generate_series(272, 1039);

-- Comme cv_enroll, que la version précédente appelle encore, avec la limite réglée par l’exploitation. Les deux prennent le même verrou.
CREATE FUNCTION cv_enter(called text, host text, door integer, life integer, most integer) RETURNS TABLE (given bigint, place integer) LANGUAGE plpgsql AS $canevif$
DECLARE orphans bigint[];
BEGIN
  PERFORM pg_advisory_xact_lock(5);
  DELETE FROM public.cv_pods p WHERE p.expires <= clock_timestamp();
  SELECT array_agg(DISTINCT l.pod) INTO orphans FROM public.cv_leases l WHERE NOT EXISTS (SELECT 1 FROM public.cv_pods p WHERE p.number = l.pod);
  DELETE FROM public.cv_leases l WHERE l.pod = ANY (orphans);
  IF EXISTS (SELECT 1 FROM public.cv_pods p WHERE p.name = called) THEN RETURN; END IF;
  -- Compter les pods, pas les places : un pod réglé plus large a pu en prendre une plus haute.
  IF (SELECT count(*) FROM public.cv_pods) < most THEN
    SELECT min(s) INTO place FROM generate_series(1, 64) s WHERE NOT EXISTS (SELECT 1 FROM public.cv_pods p WHERE p.seat = s);
  END IF;
  IF place IS NOT NULL THEN
    given := nextval('public.cv_numbers');
    INSERT INTO public.cv_pods (number, name, seat, address, port, expires) VALUES (given, called, place, host, door, clock_timestamp() + life * interval '1 millisecond');
  END IF;
  RETURN NEXT;
END $canevif$;
