export type User = { id: number; email: string }
export type Organization = { id: number; name: string; role: 'admin' | 'user' }
export type ActivityActor = { organization: Pick<Organization, 'id'>; user: Pick<User, 'id'> }
