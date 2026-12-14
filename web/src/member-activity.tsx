import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { query, useResource } from './api'
import type { ActivityEntry, Member, Page } from './models'
import { Feedback, Header, Pagination, Panel, WorkspaceLink } from './ui'

const subjectPaths = { invoice: '/invoices/', product: '/inventory/', client: '/clients/' }
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function MemberActivity() {
  const { memberId } = useParams()
  return <ActivityHistory key={memberId} memberId={memberId ?? ''} />
}

function ActivityHistory({ memberId }: { memberId: string }) {
  const [page, setPage] = useState(1)
  const { data, error } = useResource<Page<ActivityEntry> & { member: Member }>('/members/' + memberId + '/activity' + query({ page }))
  return <>
    <Header title={data?.member.email ?? 'Member activity'}
      {...(data && { description: data.member.role === 'admin' ? 'Admin' : 'User' })}
      actions={<WorkspaceLink className="button secondary" to="/members">Back to members</WorkspaceLink>} />
    <Panel title="Activity log">
      <Feedback error={error} loading={!data} />
      {data && !data.items.length && <Feedback empty="No activity recorded for this member yet." />}
      {!!data?.items.length && <div className="table-wrap"><table>
        <thead><tr><th>Action</th><th>Record</th><th>Time</th></tr></thead>
        <tbody>{data.items.map((entry) => {
          const subject = entry.subject_type
          return <tr key={entry.id}>
            <td>{entry.action}</td>
            <td>{subject === 'invoice' || subject === 'product' || subject === 'client'
              ? <WorkspaceLink className="table-link" to={subjectPaths[subject] + entry.subject_id}>{entry.detail}</WorkspaceLink>
              : entry.detail}</td>
            <td><time dateTime={entry.created_at}>{timestamp.format(new Date(entry.created_at))}</time></td>
          </tr>
        })}</tbody>
      </table></div>}
      {data && <Pagination page={data.page} total={data.total} limit={data.limit} change={setPage} />}
    </Panel>
  </>
}
