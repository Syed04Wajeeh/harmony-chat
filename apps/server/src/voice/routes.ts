import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import {
  ChannelParams,
  JoinVoiceBody,
  LeaveVoiceQuery,
  ModerateVoiceBody,
  UpdateVoiceSettingsBody,
  VoiceAdminInfo,
  VoiceInfo,
  VoiceMemberParams,
  VoicePass,
  VoiceSelfBody,
} from '@harmony/shared';
import { AppError } from '../errors.js';
import type { RateLimiter } from '../rate-limit.js';
import type { VoiceService } from './service.js';

export interface VoiceRoutesOptions {
  voice: VoiceService;
  joinLimiter: RateLimiter;
}

export const voiceRoutes: FastifyPluginCallbackZod<VoiceRoutesOptions> = (
  app,
  { voice, joinLimiter },
  done,
) => {
  // The one call that answers while voice is off: with `enabled: false`, so the app shows nothing.
  app.get(
    '/voice',
    { config: { humanOnly: true }, schema: { response: { 200: VoiceInfo } } },
    (request) => voice.info(request.user.id),
  );

  app.post(
    '/voice/channels/:id/join',
    {
      config: { humanOnly: true },
      schema: { params: ChannelParams, body: JoinVoiceBody, response: { 200: VoicePass } },
    },
    async (request) => {
      if (!(await joinLimiter.consume(request.user.id))) {
        throw new AppError(429, 'rate_limited', 'You are joining calls too quickly');
      }
      return voice.join(request.user, request.params.id, request.body);
    },
  );

  app.patch(
    '/voice/me',
    { config: { humanOnly: true }, schema: { body: VoiceSelfBody } },
    async (request, reply) => {
      await voice.setSelf(request.user.id, request.body);
      return reply.code(204).send();
    },
  );

  app.delete(
    '/voice/me',
    { config: { humanOnly: true }, schema: { querystring: LeaveVoiceQuery } },
    async (request, reply) => {
      await voice.leave(request.user.id, request.query.session);
      return reply.code(204).send();
    },
  );

  app.patch(
    '/voice/channels/:id/members/:userId',
    {
      config: { humanOnly: true },
      schema: { params: VoiceMemberParams, body: ModerateVoiceBody },
    },
    async (request, reply) => {
      const { id, userId } = request.params;
      await voice.moderate(request.user, id, userId, request.body);
      return reply.code(204).send();
    },
  );

  app.delete(
    '/voice/channels/:id/members/:userId',
    { config: { humanOnly: true }, schema: { params: VoiceMemberParams } },
    async (request, reply) => {
      await voice.disconnect(request.user, request.params.id, request.params.userId);
      return reply.code(204).send();
    },
  );

  const adminOnly = (isAdmin: boolean) => {
    if (!isAdmin) throw new AppError(403, 'forbidden', 'Instance admins only');
  };

  app.get(
    '/admin/voice',
    { config: { humanOnly: true }, schema: { response: { 200: VoiceAdminInfo } } },
    async (request) => {
      adminOnly(request.user.isAdmin);
      return voice.admin();
    },
  );

  app.patch(
    '/admin/voice',
    {
      config: { humanOnly: true },
      schema: { body: UpdateVoiceSettingsBody, response: { 200: VoiceAdminInfo } },
    },
    async (request) => {
      adminOnly(request.user.isAdmin);
      return voice.configure(request.user, request.body);
    },
  );

  // Called by the media server. The signature covers the exact bytes, so the body stays a string.
  void app.register((scope, _options, ready) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', { parseAs: 'string' }, (_request, body, parsed) => {
      parsed(null, body);
    });
    scope.post(
      '/voice/webhook',
      { config: { public: true, rateLimit: false } },
      async (request, reply) => {
        const { authorization } = request.headers;
        await voice.webhook(typeof request.body === 'string' ? request.body : '', authorization);
        return reply.code(204).send();
      },
    );
    ready();
  });
  done();
};
