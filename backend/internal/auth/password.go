package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"io"
	"strconv"
	"strings"

	"golang.org/x/crypto/argon2"
)

var argonSemaphore = make(chan struct{}, 2)

const (
	argonMemory      uint32 = 64 * 1024
	argonIterations  uint32 = 3
	argonParallelism uint8  = 2
	argonSaltLength         = 16
	argonKeyLength          = 32
)

type PasswordHasher interface {
	HashPassword(password string) (string, error)
	VerifyPassword(password, encodedHash string) (bool, error)
}
type Argon2idHasher struct{}

func (Argon2idHasher) HashPassword(password string) (string, error) {
	argonSemaphore <- struct{}{}
	defer func() { <-argonSemaphore }()
	salt := make([]byte, argonSaltLength)
	if _, err := io.ReadFull(rand.Reader, salt); err != nil {
		return "", fmt.Errorf("generate password salt: %w", err)
	}
	key := argon2.IDKey([]byte(password), salt, argonIterations, argonMemory, argonParallelism, argonKeyLength)
	return fmt.Sprintf("$argon2id$v=19$m=%d,t=%d,p=%d$%s$%s", argonMemory, argonIterations, argonParallelism, base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key)), nil
}
func (Argon2idHasher) VerifyPassword(password, encodedHash string) (bool, error) {
	argonSemaphore <- struct{}{}
	defer func() { <-argonSemaphore }()
	params, salt, expected, err := parseArgonHash(encodedHash)
	if err != nil {
		return false, nil
	}
	actual := argon2.IDKey([]byte(password), salt, params.iterations, params.memory, params.parallelism, uint32(len(expected)))
	return subtle.ConstantTimeCompare(actual, expected) == 1, nil
}

type argonParams struct {
	memory, iterations uint32
	parallelism        uint8
}

func parseArgonHash(encoded string) (argonParams, []byte, []byte, error) {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" || parts[2] != "v=19" {
		return argonParams{}, nil, nil, fmt.Errorf("invalid Argon2id PHC string")
	}
	var params argonParams
	for _, part := range strings.Split(parts[3], ",") {
		pair := strings.SplitN(part, "=", 2)
		if len(pair) != 2 {
			return argonParams{}, nil, nil, fmt.Errorf("invalid Argon2 parameter")
		}
		value, err := strconv.ParseUint(pair[1], 10, 32)
		if err != nil {
			return argonParams{}, nil, nil, fmt.Errorf("invalid Argon2 parameter")
		}
		switch pair[0] {
		case "m":
			params.memory = uint32(value)
		case "t":
			params.iterations = uint32(value)
		case "p":
			if value > 255 {
				return argonParams{}, nil, nil, fmt.Errorf("invalid Argon2 parallelism")
			}
			params.parallelism = uint8(value)
		default:
			return argonParams{}, nil, nil, fmt.Errorf("unknown Argon2 parameter")
		}
	}
	if params.memory < 8*1024 || params.memory > 256*1024 || params.iterations < 1 || params.iterations > 10 || params.parallelism < 1 || params.parallelism > 8 {
		return argonParams{}, nil, nil, fmt.Errorf("Argon2 parameters are outside safe bounds")
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil || len(salt) < 8 || len(salt) > 64 {
		return argonParams{}, nil, nil, fmt.Errorf("invalid Argon2 salt")
	}
	hash, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(hash) < 16 || len(hash) > 64 {
		return argonParams{}, nil, nil, fmt.Errorf("invalid Argon2 output")
	}
	return params, salt, hash, nil
}
