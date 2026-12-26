-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
-- Plusieurs pods sur la même base (lot 44, étape D1). Le temps qui compte est toujours celui de PostgreSQL.

-- Étapes ajoutées après le socle. À part de cv_schema : une version qui ne les connaît pas sert encore la base.
-- « needs » : dernière étape qu’une version doit connaître pour servir la base une fois celle-ci posée ; une étape qui n’ajoute que des choses garde le socle.
CREATE TABLE cv_steps (rank bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL UNIQUE, digest text NOT NULL, needs text NOT NULL DEFAULT '0001-socle', installed_at timestamptz NOT NULL DEFAULT now());

-- Numéros des pods et des baux : ils ne reviennent jamais en arrière et ne resservent pas.
CREATE SEQUENCE cv_numbers;
CREATE TABLE cv_pods (number bigint PRIMARY KEY, name text NOT NULL UNIQUE, seat integer NOT NULL UNIQUE CHECK (seat BETWEEN 1 AND 16), address text, port integer, expires timestamptz NOT NULL);
-- Un tableau (son identifiant) ou une tâche (« service:… ») appartient au pod nommé, tant que ce pod vit.
CREATE TABLE cv_leases (subject text PRIMARY KEY, pod bigint NOT NULL, number bigint NOT NULL UNIQUE);
CREATE INDEX cv_leases_pod ON cv_leases (pod);
-- Ce que les pods s’annoncent, écrit avec le changement lui-même. « xact » permet de n’en manquer aucune, quel que soit l’ordre des enregistrements.
CREATE TABLE cv_news (rank bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, xact xid8 NOT NULL DEFAULT pg_current_xact_id(), pod bigint NOT NULL, kind text NOT NULL CHECK (length(kind) <= 40), subject text CHECK (length(subject) <= 200), detail text CHECK (length(detail) <= 1000), at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX cv_news_xact ON cv_news (xact);
CREATE INDEX cv_news_at ON cv_news (at);
-- Un compteur d’écritures par fil de chaque pod : deux pods ne s’attendent pas pour se compter.
INSERT INTO cv_meta (slot) SELECT generate_series(16, 271);

-- Dans la transaction qui écrit, une fois ses verrous pris : ils durent jusqu’à sa fin, et cv_take attend les mêmes.
CREATE FUNCTION cv_fenced(writer bigint, board text, lease bigint) RETURNS void LANGUAGE plpgsql AS $canevif$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.cv_pods WHERE number = writer AND expires > clock_timestamp()) THEN
    RAISE EXCEPTION 'Ce pod n’est plus reconnu : il n’écrit plus.' USING ERRCODE = 'CV004';
  END IF;
  -- Les verrous pris ici retiennent les autres pods : une transaction figée est coupée avant la fin du bail. Une lecture, elle, garde son temps.
  PERFORM set_config('idle_in_transaction_session_timeout', '2s', true);
  IF board IS NULL THEN RETURN; END IF;
  -- Une lecture à instantané fixe devenue écriture verrait un ancien bail : verrouiller la ligne la fait refuser, puis rejouer.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    PERFORM 1 FROM public.cv_leases WHERE subject = board FOR SHARE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cv_leases WHERE subject = board AND pod = writer AND number = lease) THEN
    RAISE EXCEPTION 'Ce tableau n’appartient plus à ce pod.' USING ERRCODE = 'CV003';
  END IF;
END $canevif$;

-- Un pod entre. Rien n’est rendu si un pod vivant porte ce nom ; sans place, le numéro est nul.
CREATE FUNCTION cv_enroll(called text, host text, door integer, life integer) RETURNS TABLE (given bigint, place integer) LANGUAGE plpgsql AS $canevif$
DECLARE orphans bigint[];
BEGIN
  PERFORM pg_advisory_xact_lock(5);
  DELETE FROM public.cv_pods p WHERE p.expires <= clock_timestamp();
  -- La condition porte sur la ligne elle-même : un bail repris entre-temps par un pod vivant se relit, et reste.
  SELECT array_agg(DISTINCT l.pod) INTO orphans FROM public.cv_leases l WHERE NOT EXISTS (SELECT 1 FROM public.cv_pods p WHERE p.number = l.pod);
  DELETE FROM public.cv_leases l WHERE l.pod = ANY (orphans);
  IF EXISTS (SELECT 1 FROM public.cv_pods p WHERE p.name = called) THEN RETURN; END IF;
  SELECT min(s) INTO place FROM generate_series(1, 16) s WHERE NOT EXISTS (SELECT 1 FROM public.cv_pods p WHERE p.seat = s);
  IF place IS NOT NULL THEN
    given := nextval('public.cv_numbers');
    INSERT INTO public.cv_pods (number, name, seat, address, port, expires) VALUES (given, called, place, host, door, clock_timestamp() + life * interval '1 millisecond');
  END IF;
  RETURN NEXT;
END $canevif$;

-- Prend un tableau ou une tâche, ou dit qui le tient. Aucune ligne : ce tableau n’existe pas.
CREATE FUNCTION cv_take(asked text, taker bigint) RETURNS TABLE (holder bigint, lease bigint, called text, host text, door integer) LANGUAGE plpgsql AS $canevif$
BEGIN
  -- Tenu par un autre pod vivant : le dire sans retenir ses écritures.
  SELECT l.pod, l.number, p.name, p.address, p.port INTO holder, lease, called, host, door
    FROM public.cv_leases l JOIN public.cv_pods p ON p.number = l.pod WHERE l.subject = asked AND l.pod <> taker AND p.expires > clock_timestamp();
  IF FOUND THEN RETURN NEXT; RETURN; END IF;
  -- Les verrous d’une écriture de ce tableau : tout ce que l’ancien pod écrivait encore est fini, et rien ne peut commencer.
  PERFORM pg_advisory_xact_lock_shared(1);
  PERFORM pg_advisory_xact_lock(4, hashtext(asked));
  IF NOT EXISTS (SELECT 1 FROM public.cv_pods p WHERE p.number = taker AND p.expires > clock_timestamp()) THEN
    RAISE EXCEPTION 'Ce pod n’est plus reconnu : il ne prend rien.' USING ERRCODE = 'CV004';
  END IF;
  IF asked !~ '^service:' AND NOT EXISTS (SELECT 1 FROM public.boards b WHERE b.id = asked) THEN RETURN; END IF;
  -- Un pod échu perd tout d’un coup. S’il vient de se renouveler, la condition se relit et il garde ce qu’il a.
  DELETE FROM public.cv_pods p USING public.cv_leases l WHERE l.subject = asked AND p.number = l.pod AND p.expires <= clock_timestamp();
  SELECT l.pod, l.number, p.name, p.address, p.port INTO holder, lease, called, host, door
    FROM public.cv_leases l JOIN public.cv_pods p ON p.number = l.pod WHERE l.subject = asked;
  IF holder IS NULL THEN
    holder := taker;
    lease := nextval('public.cv_numbers');
    INSERT INTO public.cv_leases AS l (subject, pod, number) VALUES (asked, taker, lease) ON CONFLICT (subject) DO UPDATE SET pod = excluded.pod, number = excluded.number;
  END IF;
  RETURN NEXT;
END $canevif$;

-- Rend (« heir » nul) ou cède à un pod vivant. Faux : rien n’a changé.
CREATE FUNCTION cv_leave(given text, giver bigint, heir text) RETURNS boolean LANGUAGE plpgsql AS $canevif$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(1);
  PERFORM pg_advisory_xact_lock(4, hashtext(given));
  IF heir IS NULL THEN DELETE FROM public.cv_leases l WHERE l.subject = given AND l.pod = giver;
  ELSE UPDATE public.cv_leases l SET pod = p.number, number = nextval('public.cv_numbers') FROM public.cv_pods p
    WHERE l.subject = given AND l.pod = giver AND p.name = heir AND p.number <> giver AND p.expires > clock_timestamp();
  END IF;
  RETURN FOUND;
END $canevif$;
