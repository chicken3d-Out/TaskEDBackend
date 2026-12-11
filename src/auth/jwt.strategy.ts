import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UsersService } from '../users/users.service';
import { cachedUser } from '../users/user-cache';

export interface JwtPayload {
  sub: string; // user id
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private config: ConfigService,
    private usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_SECRET')!,
    });
  }

  // Deliberately re-fetches the user on every request instead of trusting
  // the JWT payload, so a role change or approval takes effect immediately
  // without waiting for the token to expire.
  async validate(payload: JwtPayload) {
    // kept for a few seconds and shared between requests that arrive together (see user-cache.ts)
    const user = await cachedUser(payload.sub, () => this.usersService.findById(payload.sub));
    if (!user) throw new UnauthorizedException('User no longer exists');
    return user;
  }
}
