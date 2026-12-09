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

export type CampusEvent = {
  id: UUID;
  title: string;
  description: string;
  category: EventCategory;
  location: string;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  status: EventStatus;
  createdAt: string;
  updatedAt: string;
};

export type EventInput = {
  title: string;
  description: string;
  category: EventCategory;
  location: string;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
};

export type ModerationLog = {
  id: UUID;
  actorUserId: UUID;
  actorRole: UserRole;
  fromStatus: EventStatus;
  toStatus: EventStatus;
  comment: string | null;
  createdAt: string;
};
