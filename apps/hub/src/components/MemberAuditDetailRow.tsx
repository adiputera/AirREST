/**
 * Shared expandable detail row rendering Added/Last Modified audit metadata
 * for Team and Project member directory tables.
 *
 * @author Yusuf F. Adiputera
 */
import React from 'react';
import { t } from '@airrest/common/i18n';
import { AuditMetadataBanner } from './AuditMetadataBanner';

export interface MemberAuditMetadata {
  created_at?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  updated_at?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
}

export interface MemberAuditDetailRowProps {
  rowKey: string;
  colSpan: number;
  member: MemberAuditMetadata;
}

/**
 * Renders the expandable audit metadata row for a team or project member entry.
 */
export function renderMemberAuditDetailRow({
  rowKey,
  colSpan,
  member,
}: MemberAuditDetailRowProps): React.ReactNode {
  const hasMetadata = Boolean(
    member.created_at ||
      member.created_by_name ||
      member.created_by_email ||
      member.updated_at ||
      member.last_modified_by_name ||
      member.last_modified_by_email
  );

  return (
    <tr key={`${rowKey}-detail`} className="bg-zinc-950/70">
      <td colSpan={colSpan} className="px-4 py-3">
        <div
          data-crafted-by="yusuf-adiputera"
          className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 px-4 pb-3.5 pt-1"
        >
          {hasMetadata ? (
            <AuditMetadataBanner
              createdAt={member.created_at}
              createdByName={member.created_by_name}
              createdByEmail={member.created_by_email}
              createdByInactive={member.created_by_inactive}
              updatedAt={member.updated_at}
              lastModifiedByName={member.last_modified_by_name}
              lastModifiedByEmail={member.last_modified_by_email}
              lastModifiedByInactive={member.last_modified_by_inactive}
              createdLabel={t('hub.members.addedLabel')}
              updatedLabel={t('hub.members.lastModifiedLabel')}
            />
          ) : (
            <p className="pt-2 text-[11px] text-zinc-500">{t('hub.members.noAuditMetadata')}</p>
          )}
        </div>
      </td>
    </tr>
  );
}

/**
 * Functional component wrapper for {@link renderMemberAuditDetailRow}.
 */
export const MemberAuditDetailRow: React.FC<MemberAuditDetailRowProps> = (props) => (
  <>{renderMemberAuditDetailRow(props)}</>
);
