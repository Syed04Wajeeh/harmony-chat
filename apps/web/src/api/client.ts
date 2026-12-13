import {
  AgentSetupCode,
  AgentSetupStatus,
  Attachment,
  DirectoryResponse,
  LobbyResponse,
  SendInvitesResponse,
  Bot,
  CreatedBot,
  CreatedWebhook,
  EffectivePermissions,
  ErrorResponse,
  Guild,
  GuildMembersResponse,
  GuildModule,
  GuildModulesResponse,
  GuildSummary,
  Channel,
  ListSchedulesResponse,
  Schedule,
  ChannelSummary,
  CustomTheme,
  ListThemesResponse,
  UserSettings,
  Invite,
  InvitePreview,
  ListBotsResponse,
  ListChannelsResponse,
  ListCommandsResponse,
  ListDeliveriesResponse,
  ListOverwritesResponse,
  ListRolesResponse,
  ListGuildsResponse,
  ListMessagesResponse,
  ListUsersResponse,
  ListPanelsResponse,
  InvokeCommandResponse,
  Panel,
  ListEmojiResponse,
  GuildEmoji,
  MyEmojiResponse,
  MyPerksResponse,
  PerksOverview,
  UserProfileResponse,
  ListWebhooksResponse,
  PreviewWebhookResponse,
  Webhook,
  Me,
  MembersResponse,
  Message,
  PinsResponse,
  PresenceResponse,
  ReadState,
  RotatedSigningSecret,
  RotatedToken,
  Role,
  type AgentSetupChoices,
  type CreateBotBody,
  type CreateChannelBody,
  type CreateRoleBody,
  type CreateWebhookBody,
  type PreviewWebhookBody,
  type UpdateWebhookBody,
  type InvokeActionBody,
  type PutOverwriteBody,
  type UpdateRoleBody,
  type DELIVERY_STATUSES,
  type UpdateBotBody,
  type UpdateGuildBody,
  type UpdateGuildModuleBody,
  type SettingsPatch,
  type DirectoryQuery,
  type ThemeInput,
  type UpdateProfileBody,
  type Perk,
  type UserStatus,
  VoiceAdminInfo,
  VoiceInfo,
  VoicePass,
  type JoinVoiceBody,
  type ModerateVoiceBody,
  type UpdateVoiceSettingsBody,
  type VoiceSelfBody,
} from '@harmony/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface Schema<T> {
  parse(data: unknown): T;
}

interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  schema?: Schema<T>;
  signal?: AbortSignal | undefined;
}

export async function parseError(res: Response): Promise<ApiError> {
  const body: unknown = await res.json().catch(() => null);
  const parsed = ErrorResponse.safeParse(body);
  if (parsed.success) return new ApiError(res.status, parsed.data.code, parsed.data.message);
  const message =
    res.status === 413 ? 'That file is too large' : `Request failed (${String(res.status)})`;
  return new ApiError(res.status, 'http_error', message);
}

/** Modules use this for their own endpoints. */
export async function request<T = void>(path: string, options: RequestOptions<T> = {}): Promise<T> {
  const { method = 'GET', body, schema, signal } = options;
  const res = await fetch(path, {
    method,
    signal: signal ?? null,
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!res.ok) throw await parseError(res);
  if (res.status === 204 || !schema) return undefined as T;
  return schema.parse(await res.json());
}

const enc = encodeURIComponent;

export const api = {
  me: (signal?: AbortSignal) => request('/api/me', { schema: Me, signal }),
  setStatus: (status: UserStatus) =>
    request('/api/me', { method: 'PATCH', body: { status }, schema: Me }),
  settings: (signal?: AbortSignal) => request('/api/me/settings', { schema: UserSettings, signal }),
  patchSettings: (version: number, patch: SettingsPatch) =>
    request('/api/me/settings', {
      method: 'PATCH',
      body: { version, ...patch },
      schema: UserSettings,
    }),
  themes: async (signal?: AbortSignal) =>
    (await request('/api/me/themes', { schema: ListThemesResponse, signal })).themes,
  createTheme: (body: ThemeInput) =>
    request('/api/me/themes', { method: 'POST', body, schema: CustomTheme }),
  updateTheme: (id: string, body: ThemeInput) =>
    request(`/api/me/themes/${id}`, { method: 'PUT', body, schema: CustomTheme }),
  deleteTheme: (id: string) => request(`/api/me/themes/${id}`, { method: 'DELETE' }),
  users: (signal?: AbortSignal) => request('/api/users', { schema: ListUsersResponse, signal }),
  directory: (
    query: Partial<Omit<DirectoryQuery, 'limit' | 'offset'>> & { limit?: number; offset?: number },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') params.set(key, String(value));
    }
    return request(`/api/directory?${params.toString()}`, { schema: DirectoryResponse, signal });
  },
  lobby: () => request('/api/admin/lobby', { schema: LobbyResponse }),
  setLobby: (guildId: string | null) =>
    request('/api/admin/lobby', { method: 'PUT', body: { guildId }, schema: LobbyResponse }),
  voice: () => request('/api/voice', { schema: VoiceInfo }),
  joinVoice: (channelId: string, body: JoinVoiceBody) =>
    request(`/api/voice/channels/${channelId}/join`, { method: 'POST', body, schema: VoicePass }),
  updateVoiceSelf: (body: VoiceSelfBody) => request('/api/voice/me', { method: 'PATCH', body }),
  leaveVoice: (session: string) =>
    request(`/api/voice/me?session=${session}`, { method: 'DELETE' }),
  moderateVoice: (channelId: string, userId: string, body: ModerateVoiceBody) =>
    request(`/api/voice/channels/${channelId}/members/${userId}`, { method: 'PATCH', body }),
  disconnectVoice: (channelId: string, userId: string) =>
    request(`/api/voice/channels/${channelId}/members/${userId}`, { method: 'DELETE' }),
  voiceAdmin: () => request('/api/admin/voice', { schema: VoiceAdminInfo }),
  updateVoiceAdmin: (body: UpdateVoiceSettingsBody) =>
    request('/api/admin/voice', { method: 'PATCH', body, schema: VoiceAdminInfo }),
  sendInvites: (guildId: string, userIds: string[]) =>
    request(`/api/guilds/${guildId}/invites/send`, {
      method: 'POST',
      body: { userIds },
      schema: SendInvitesResponse,
    }),
  profile: (userId: string, guildId?: string, signal?: AbortSignal) =>
    request(`/api/users/${userId}/profile${guildId ? `?guildId=${guildId}` : ''}`, {
      schema: UserProfileResponse,
      signal,
    }),
  updateProfile: (body: UpdateProfileBody) => request('/api/me/profile', { method: 'PATCH', body }),
  myEmoji: async (signal?: AbortSignal) =>
    (await request('/api/me/emoji', { schema: MyEmojiResponse, signal })).emoji,
  guildEmoji: async (guildId: string, signal?: AbortSignal) =>
    (await request(`/api/guilds/${guildId}/emoji`, { schema: ListEmojiResponse, signal })).emoji,
  createEmoji: (guildId: string, name: string, attachmentId: string) =>
    request(`/api/guilds/${guildId}/emoji`, {
      method: 'POST',
      body: { name, attachmentId },
      schema: GuildEmoji,
    }),
  renameEmoji: (guildId: string, emojiId: string, name: string) =>
    request(`/api/guilds/${guildId}/emoji/${emojiId}`, {
      method: 'PATCH',
      body: { name },
      schema: GuildEmoji,
    }),
  deleteEmoji: (guildId: string, emojiId: string) =>
    request(`/api/guilds/${guildId}/emoji/${emojiId}`, { method: 'DELETE' }),
  myPerks: (signal?: AbortSignal) => request('/api/me/perks', { schema: MyPerksResponse, signal }),
  perksOverview: (signal?: AbortSignal) =>
    request('/api/admin/perks', { schema: PerksOverview, signal }),
  grantPerk: (userId: string, perk: Perk) =>
    request(`/api/admin/users/${userId}/perks`, { method: 'PUT', body: { perk } }),
  revokePerk: (userId: string, perk: Perk) =>
    request(`/api/admin/users/${userId}/perks/${perk}`, { method: 'DELETE' }),
  presence: async (signal?: AbortSignal) =>
    (await request('/api/presence', { schema: PresenceResponse, signal })).presence,

  guilds: async (signal?: AbortSignal) =>
    (await request('/api/guilds', { schema: ListGuildsResponse, signal })).guilds,
  createGuild: (name: string) =>
    request('/api/guilds', { method: 'POST', body: { name }, schema: GuildSummary }),
  updateGuild: (id: string, body: UpdateGuildBody) =>
    request(`/api/guilds/${id}`, { method: 'PATCH', body, schema: Guild }),
  deleteGuild: (id: string) => request(`/api/guilds/${id}`, { method: 'DELETE' }),
  leaveGuild: (id: string) => request(`/api/guilds/${id}/leave`, { method: 'POST' }),
  guildChannels: async (id: string, signal?: AbortSignal) =>
    (await request(`/api/guilds/${id}/channels`, { schema: ListChannelsResponse, signal }))
      .channels,
  guildMembers: async (id: string, signal?: AbortSignal) =>
    (await request(`/api/guilds/${id}/members`, { schema: GuildMembersResponse, signal })).members,
  guildModules: async (guildId: string, signal?: AbortSignal) =>
    (await request(`/api/guilds/${guildId}/modules`, { schema: GuildModulesResponse, signal }))
      .modules,
  updateGuildModule: (guildId: string, moduleId: string, body: UpdateGuildModuleBody) =>
    request(`/api/guilds/${guildId}/modules/${enc(moduleId)}`, {
      method: 'PUT',
      body,
      schema: GuildModule,
    }),
  updateChannel: (id: string, body: { name?: string; topic?: string | null; botFeed?: boolean }) =>
    request(`/api/channels/${id}`, { method: 'PATCH', body, schema: Channel }),
  setChannelBots: (id: string, botIds: readonly string[]) =>
    request(`/api/channels/${id}/bots`, { method: 'PUT', body: { botIds }, schema: Channel }),
  channelSchedules: async (id: string, signal?: AbortSignal) =>
    (await request(`/api/channels/${id}/schedules`, { schema: ListSchedulesResponse, signal }))
      .schedules,
  setSchedulePaused: (rowId: string, paused: boolean) =>
    request(`/api/schedules/${rowId}`, { method: 'PATCH', body: { paused }, schema: Schedule }),
  deleteSchedule: (rowId: string) => request(`/api/schedules/${rowId}`, { method: 'DELETE' }),
  roles: async (guildId: string, signal?: AbortSignal) =>
    (await request(`/api/guilds/${guildId}/roles`, { schema: ListRolesResponse, signal })).roles,
  createRole: (guildId: string, body: CreateRoleBody) =>
    request(`/api/guilds/${guildId}/roles`, { method: 'POST', body, schema: Role }),
  updateRole: (guildId: string, roleId: string, body: UpdateRoleBody) =>
    request(`/api/guilds/${guildId}/roles/${roleId}`, { method: 'PATCH', body, schema: Role }),
  deleteRole: (guildId: string, roleId: string) =>
    request(`/api/guilds/${guildId}/roles/${roleId}`, { method: 'DELETE' }),
  reorderRoles: async (guildId: string, roleIds: readonly string[]) =>
    (
      await request(`/api/guilds/${guildId}/roles/order`, {
        method: 'PATCH',
        body: { roleIds },
        schema: ListRolesResponse,
      })
    ).roles,
  assignRole: (guildId: string, userId: string, roleId: string) =>
    request(`/api/guilds/${guildId}/members/${userId}/roles/${roleId}`, { method: 'PUT' }),
  revokeRole: (guildId: string, userId: string, roleId: string) =>
    request(`/api/guilds/${guildId}/members/${userId}/roles/${roleId}`, { method: 'DELETE' }),
  setNickname: (guildId: string, userId: string, nickname: string | null) =>
    request(`/api/guilds/${guildId}/members/${userId}`, { method: 'PATCH', body: { nickname } }),
  kickMember: (guildId: string, userId: string) =>
    request(`/api/guilds/${guildId}/members/${userId}`, { method: 'DELETE' }),
  permissions: (guildId: string, channelId?: string, signal?: AbortSignal) =>
    request(`/api/guilds/${guildId}/permissions/@me${channelId ? `?channelId=${channelId}` : ''}`, {
      schema: EffectivePermissions,
      signal,
    }),
  overwrites: async (channelId: string, signal?: AbortSignal) =>
    (
      await request(`/api/channels/${channelId}/overwrites`, {
        schema: ListOverwritesResponse,
        signal,
      })
    ).overwrites,
  putOverwrite: async (
    channelId: string,
    targetType: 'role' | 'member',
    targetId: string,
    body: PutOverwriteBody,
  ) =>
    (
      await request(`/api/channels/${channelId}/overwrites/${targetType}/${targetId}`, {
        method: 'PUT',
        body,
        schema: ListOverwritesResponse,
      })
    ).overwrites,
  createInvite: (guildId: string) =>
    request(`/api/guilds/${guildId}/invites`, { method: 'POST', body: {}, schema: Invite }),
  invitePreview: (code: string, signal?: AbortSignal) =>
    request(`/api/invites/${enc(code)}`, { schema: InvitePreview, signal }),
  acceptInvite: (code: string) =>
    request(`/api/invites/${enc(code)}/accept`, { method: 'POST', schema: GuildSummary }),

  channels: async (signal?: AbortSignal) =>
    (await request('/api/channels', { schema: ListChannelsResponse, signal })).channels,
  createChannel: (guildId: string, body: CreateChannelBody) =>
    request(`/api/guilds/${guildId}/channels`, {
      method: 'POST',
      body,
      schema: ChannelSummary,
    }),
  openDm: (userId: string) =>
    request('/api/dms', { method: 'POST', body: { userId }, schema: ChannelSummary }),
  channelMembers: async (id: string, signal?: AbortSignal) =>
    (await request(`/api/channels/${id}/members`, { schema: MembersResponse, signal })).members,
  addChannelMember: (id: string, userId: string) =>
    request(`/api/channels/${id}/members`, { method: 'POST', body: { userId } }),
  markRead: (channelId: string, messageId: string) =>
    request(`/api/channels/${channelId}/read`, {
      method: 'POST',
      body: { messageId },
      schema: ReadState,
    }),

  messages: (
    channelId: string,
    options: { before?: string; limit?: number; signal?: AbortSignal } = {},
  ) => {
    const query = new URLSearchParams();
    if (options.before) query.set('before', options.before);
    if (options.limit) query.set('limit', String(options.limit));
    const suffix = query.size ? `?${query.toString()}` : '';
    return request(`/api/channels/${channelId}/messages${suffix}`, {
      schema: ListMessagesResponse,
      signal: options.signal,
    });
  },
  editMessage: (id: string, content: string) =>
    request(`/api/messages/${id}`, { method: 'PATCH', body: { content }, schema: Message }),
  deleteMessage: (id: string) => request(`/api/messages/${id}`, { method: 'DELETE' }),
  addReaction: (id: string, emoji: string) =>
    request(`/api/messages/${id}/reactions/${enc(emoji)}`, { method: 'PUT' }),
  removeReaction: (id: string, emoji: string) =>
    request(`/api/messages/${id}/reactions/${enc(emoji)}`, { method: 'DELETE' }),
  pin: (id: string) => request(`/api/messages/${id}/pin`, { method: 'PUT', schema: Message }),
  unpin: (id: string) => request(`/api/messages/${id}/pin`, { method: 'DELETE', schema: Message }),
  pins: async (channelId: string, signal?: AbortSignal) =>
    (await request(`/api/channels/${channelId}/pins`, { schema: PinsResponse, signal })).messages,
  panels: async (channelId: string, signal?: AbortSignal) =>
    (await request(`/api/channels/${channelId}/panels`, { schema: ListPanelsResponse, signal }))
      .panels,
  setPanelPinned: (id: string, pinned: boolean) =>
    request(`/api/panels/${id}`, { method: 'PATCH', body: { pinned }, schema: Panel }),
  deletePanel: (id: string) => request(`/api/panels/${id}`, { method: 'DELETE' }),
  invokeAction: (body: InvokeActionBody) =>
    request('/api/interactions/actions', {
      method: 'POST',
      body,
      schema: InvokeCommandResponse,
    }),
  guildCommands: async (guildId: string, signal?: AbortSignal) =>
    (await request(`/api/guilds/${guildId}/commands`, { schema: ListCommandsResponse, signal }))
      .commands,

  bots: async (signal?: AbortSignal) =>
    (await request('/api/bots', { schema: ListBotsResponse, signal })).bots,
  bot: (id: string, signal?: AbortSignal) => request(`/api/bots/${id}`, { schema: Bot, signal }),
  createBot: (body: CreateBotBody) =>
    request('/api/bots', { method: 'POST', body, schema: CreatedBot }),
  updateBot: (id: string, body: UpdateBotBody) =>
    request(`/api/bots/${id}`, { method: 'PATCH', body, schema: Bot }),
  createAgentSetup: (botId: string, body: AgentSetupChoices) =>
    request(`/api/bots/${botId}/agent-setup`, { method: 'POST', body, schema: AgentSetupCode }),
  agentSetupWaiting: async (botId: string, signal?: AbortSignal) =>
    (await request(`/api/bots/${botId}/agent-setup`, { schema: AgentSetupStatus, signal })).waiting,
  deleteBot: (id: string) => request(`/api/bots/${id}`, { method: 'DELETE' }),
  rotateBotToken: async (id: string) =>
    (await request(`/api/bots/${id}/token`, { method: 'POST', schema: RotatedToken })).token,
  rotateSigningSecret: async (id: string) =>
    (
      await request(`/api/bots/${id}/signing-secret`, {
        method: 'POST',
        schema: RotatedSigningSecret,
      })
    ).signingSecret,
  deliveries: async (
    botId: string,
    options: {
      status?: (typeof DELIVERY_STATUSES)[number] | undefined;
      before?: string | undefined;
      limit?: number;
      signal?: AbortSignal;
    } = {},
  ) => {
    const query = new URLSearchParams();
    if (options.status) query.set('status', options.status);
    if (options.before) query.set('before', options.before);
    if (options.limit) query.set('limit', String(options.limit));
    const suffix = query.size ? `?${query.toString()}` : '';
    return (
      await request(`/api/bots/${botId}/deliveries${suffix}`, {
        schema: ListDeliveriesResponse,
        signal: options.signal,
      })
    ).deliveries;
  },
  redeliver: (botId: string, deliveryId: string) =>
    request(`/api/bots/${botId}/deliveries/${deliveryId}/redeliver`, { method: 'POST' }),
  addGuildBot: (guildId: string, botId: string) =>
    request(`/api/guilds/${guildId}/bots`, { method: 'POST', body: { botId } }),
  removeGuildBot: (guildId: string, botId: string) =>
    request(`/api/guilds/${guildId}/bots/${botId}`, { method: 'DELETE' }),

  webhooks: async (channelId: string, signal?: AbortSignal) =>
    (await request(`/api/channels/${channelId}/webhooks`, { schema: ListWebhooksResponse, signal }))
      .webhooks,
  createWebhook: (channelId: string, body: CreateWebhookBody) =>
    request(`/api/channels/${channelId}/webhooks`, {
      method: 'POST',
      body,
      schema: CreatedWebhook,
    }),
  updateWebhook: (id: string, body: UpdateWebhookBody) =>
    request(`/api/webhooks/${id}`, { method: 'PATCH', body, schema: Webhook }),
  previewWebhook: (id: string, body: PreviewWebhookBody, signal?: AbortSignal) =>
    request(`/api/webhooks/${id}/preview`, {
      method: 'POST',
      body,
      schema: PreviewWebhookResponse,
      signal,
    }),
  deleteWebhook: (id: string) => request(`/api/webhooks/${id}`, { method: 'DELETE' }),

  search: (options: { q: string; channelId?: string; before?: string; signal?: AbortSignal }) => {
    const query = new URLSearchParams({ q: options.q });
    if (options.channelId) query.set('channelId', options.channelId);
    if (options.before) query.set('before', options.before);
    return request(`/api/search?${query.toString()}`, {
      schema: ListMessagesResponse,
      signal: options.signal,
    });
  },
};

/** Uploads one file with progress. Resolves with the stored attachment. */
export function uploadFile(
  file: File,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/uploads');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => {
      const body: unknown = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) {
        const parsed = Attachment.safeParse(body);
        if (parsed.success) resolve(parsed.data);
        else reject(new ApiError(xhr.status, 'bad_response', 'Unexpected upload response'));
        return;
      }
      const error = ErrorResponse.safeParse(body);
      reject(
        error.success
          ? new ApiError(xhr.status, error.data.code, error.data.message)
          : new ApiError(
              xhr.status,
              'http_error',
              xhr.status === 413 ? 'That file is too large' : 'Upload failed',
            ),
      );
    };
    xhr.onerror = () => reject(new ApiError(0, 'network', 'Network error during upload'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    options.signal?.addEventListener('abort', () => xhr.abort(), { once: true });

    const form = new FormData();
    form.append('file', file, file.name);
    xhr.send(form);
  });
}
