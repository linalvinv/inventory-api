import type { PoolClient } from 'pg'
import type { ActivityActor } from '../models'

type Subject = 'invoice' | 'product' | 'client' | 'invitation' | 'member'

async function record(
  database: PoolClient,
  actor: ActivityActor,
  action: string,
  subject: Subject,
  subjectId: number,
  detail: string,
) {
  await database.query(
    `INSERT INTO member_activity (organization_id, actor_user_id, action, subject_type, subject_id, detail)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [actor.organization.id, actor.user.id, action, subject, subjectId, detail],
  )
}

export = { record }
