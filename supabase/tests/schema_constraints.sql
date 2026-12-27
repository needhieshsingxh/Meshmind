DO $test$
DECLARE s1 uuid:=gen_random_uuid(); s2 uuid:=gen_random_uuid(); a1 uuid:=gen_random_uuid(); a2 uuid:=gen_random_uuid(); r1 uuid:=gen_random_uuid(); r2 uuid:=gen_random_uuid(); n uuid:=gen_random_uuid();
BEGIN
  BEGIN
    INSERT INTO "meshmind"."DemoSession" ("id","tokenHash","expiresAt") VALUES (s1,repeat('a',64),now()+interval '1 hour'),(s2,repeat('b',64),now()+interval '1 hour');
    INSERT INTO "meshmind"."Agent" ("id","sessionId","slug","name","ownerLabel","capabilities","permissions","publicKey","encryptedKey")
    VALUES (a1,s1,'constraint-fixture','Fixture A','Synthetic owner A',ARRAY['analyze'],ARRAY['attendance:read'],'test-public','test-encrypted'),(a2,s2,'constraint-fixture','Fixture B','Synthetic owner B',ARRAY['verify'],ARRAY['report:verify'],'test-public','test-encrypted');
    INSERT INTO "meshmind"."Run" ("id","sessionId","fixtureVersion","updatedAt") VALUES (r1,s1,'sql-test',now()),(r2,s2,'sql-test',now());
    INSERT INTO "meshmind"."Assignment" ("sessionId","runId","agentId","role","reason") VALUES (s1,r1,a1,'ANALYST','test');
    BEGIN
      INSERT INTO "meshmind"."Assignment" ("sessionId","runId","agentId","role","reason") VALUES (s1,r1,a2,'VERIFIER','wrong scope');
      RAISE EXCEPTION 'cross-scope assignment unexpectedly allowed';
    EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    BEGIN
      INSERT INTO "meshmind"."Run" ("id","sessionId","fixtureVersion","updatedAt") VALUES (gen_random_uuid(),s1,'duplicate-active',now());
      RAISE EXCEPTION 'second active run unexpectedly allowed';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    INSERT INTO "meshmind"."ConsumedNonce" ("sessionId","agentId","runId","nonce") VALUES (s1,a1,r1,n);
    BEGIN
      INSERT INTO "meshmind"."ConsumedNonce" ("sessionId","agentId","runId","nonce") VALUES (s1,a1,r1,n);
      RAISE EXCEPTION 'duplicate nonce unexpectedly allowed';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    INSERT INTO "meshmind"."ReputationEvent" ("id","sessionId","agentId","runId","delta","decision") VALUES (gen_random_uuid(),s1,a1,r1,5,'verified_contributor');
    BEGIN
      INSERT INTO "meshmind"."ReputationEvent" ("id","sessionId","agentId","runId","delta","decision") VALUES (gen_random_uuid(),s1,a1,r1,5,'verified_contributor');
      RAISE EXCEPTION 'duplicate credit unexpectedly allowed';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      INSERT INTO "meshmind"."ReputationEvent" ("id","sessionId","agentId","runId","delta","decision") VALUES (gen_random_uuid(),s2,a2,r2,100,'verified_contributor');
      RAISE EXCEPTION 'invalid delta unexpectedly allowed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      UPDATE "meshmind"."Run" SET "state"='CANCELLED' WHERE "id"=r1;
      RAISE EXCEPTION 'missing cancellation timestamp unexpectedly allowed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    UPDATE "meshmind"."Run" SET "state"='CANCELLED',"cancelledAt"=now(),"version"=1 WHERE "id"=r1;
    IF (SELECT "version" FROM "meshmind"."Run" WHERE "id"=r1) <> 1 THEN RAISE EXCEPTION 'version update failed'; END IF;
    RAISE EXCEPTION USING MESSAGE='MM_CONSTRAINT_TESTS_ROLLBACK', ERRCODE='P0001';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'MM_CONSTRAINT_TESTS_ROLLBACK' THEN RAISE; END IF;
  END;
END $test$;
SELECT 'passed: cross-scope FK, active-run uniqueness, nonce uniqueness, ledger uniqueness/delta, cancel constraint/version; synthetic inserts rolled back' AS result, (SELECT count(*) FROM "meshmind"."DemoSession") AS remaining_sessions;
