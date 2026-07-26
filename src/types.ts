export interface LoginInfo { tokenName: string; tokenValue: string; loginId: string }
export interface User { id?: number; userAccount?: string; userName?: string; phone?: string; userProfile?: string; userStatus?: number; vipLevel?: number }
export interface PublicUser { id: number; userAccount?: string; userName?: string; userProfile?: string }
export interface Page<T> { records: T[]; total: number; current: number; pageSize: number }
export interface Friend { user: PublicUser; blockedByMe: boolean }
export interface FriendRequest { user: PublicUser; status: string; requestMessage?: string; requestTime: string }
export interface Group { roomId: string; ownerUserId: number; groupName: string; memberLimit: number; myRole: string }
export interface GroupDetail extends Group { activeMemberCount: number }
export interface GroupMember { user: PublicUser; role: string; status: string; joinTime: string }
