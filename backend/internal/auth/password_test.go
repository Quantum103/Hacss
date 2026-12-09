package auth

import "testing"

func TestArgon2idHashAndVerify(t *testing.T) {
	hasher := Argon2idHasher{}
	hash, err := hasher.HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	if len(hash) == 0 || hash[:9] != "$argon2id" {
		t.Fatalf("unexpected PHC hash: %q", hash)
	}
	ok, err := hasher.VerifyPassword("correct horse battery staple", hash)
	if err != nil || !ok {
		t.Fatalf("expected password match, got ok=%v err=%v", ok, err)
	}
	ok, err = hasher.VerifyPassword("different password", hash)
	if err != nil || ok {
		t.Fatalf("expected password mismatch, got ok=%v err=%v", ok, err)
	}
}
func TestArgon2idRejectsMalformedOrUnboundedHash(t *testing.T) {
	for _, encoded := range []string{"", "not-a-hash", "$argon2id$v=19$m=999999999,t=99,p=1$c2FsdHNhbHQ$YWJjZGVmZ2hpamtsbW5vcA"} {
		ok, err := (Argon2idHasher{}).VerifyPassword("password", encoded)
		if err != nil || ok {
			t.Errorf("expected malformed hash to fail safely, got ok=%v err=%v", ok, err)
		}
	}
}
