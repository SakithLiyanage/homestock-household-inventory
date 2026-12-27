import type { Role } from '@shared/types';

export const ROLE_LABEL: Record<Role, string> = { owner: 'Owner', admin: 'Manager', member: 'Family member', viewer: 'Can only look' };
export const ROLE_DETAIL: Record<Exclude<Role, 'owner'>, string> = {
  admin: 'Everything, including the budget and inviting people', member: 'Add, use and buy things, and record expenses', viewer: 'See everything, change nothing',
};
