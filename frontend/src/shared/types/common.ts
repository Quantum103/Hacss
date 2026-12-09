export type UUID = string;

export type UserRole = 'student' | 'organizer' | 'admin';

export type User = {
  id: UUID;
  email: string;
  fullName: string;
  group: string | null;
  role: UserRole;
  createdAt: string;
};

export type EventCategory = 'educational' | 'sports' | 'cultural' | 'career';

export type EventStatus = 'draft' | 'pending' | 'approved' | 'rejected';

export type RegistrationStatus = 'active' | 'cancelled';
