import type { ProfileInput, User } from '../../domain/model'
import { api } from '../../lib/api'

export function updateStudentProfile(input: ProfileInput): Promise<User> {
  return api.profile(input)
}
