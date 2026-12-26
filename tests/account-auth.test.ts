import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

// Use a dedicated temp auth store file so tests never pollute real data/auth-store.json.
const tempStorePath = path.join(
  os.tmpdir(),
  `twiggy-auth-test-${process.pid}-${Date.now()}.json`
);
process.env.AUTH_STORE_PATH = tempStorePath;

import app from '../src/app';
import { reloadAuthStoreFromDisk } from '../src/services/authService';
import { getAllDishes } from '../src/services/datasetService';
import { stopAllOrderTimers } from '../src/services/orderService';

let server: http.Server;
let baseUrl: string;

const vegDishA = getAllDishes().find(
  (d) => d.restaurant_id === 'R001' && d.veg_type === 'veg' && d.allergens.length === 0
)!;
const vegDishB = getAllDishes().find(
  (d) => d.restaurant_id !== 'R001' && d.veg_type === 'veg' && d.allergens.length === 0
)!;

async function api(
  method: string,
  path: string,
  options?: { token?: string; body?: unknown }
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {};
  if (options?.token) headers.Authorization = `Bearer ${options.token}`;
  if (options?.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to obtain test server port');
      }
      baseUrl = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });
});

after(async () => {
  stopAllOrderTimers();
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  fs.rmSync(tempStorePath, { force: true });
  delete process.env.AUTH_STORE_PATH;
});

describe('Email & Password Authentication', () => {
  it('signs up a user with bcrypt-hashed password and never returns password/hash', async () => {
    const res = await api('POST', '/api/auth/signup', {
      body: {
        name: 'Aarav Sharma',
        email: 'Aarav@Example.com',
        password: 'StrongPassword123',
      },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.tokenType, 'Bearer');
    assert.match(String(res.body.token), /^[0-9a-f]{64}$/);

    const user = res.body.user as Record<string, unknown>;
    assert.equal(user.name, 'Aarav Sharma');
    assert.equal(user.email, 'aarav@example.com');
    assert.equal('password' in user, false);
    assert.equal('passwordHash' in user, false);

    // Duplicate email rejected with 409
    const dup = await api('POST', '/api/auth/signup', {
      body: {
        name: 'Duplicate',
        email: 'aarav@example.com',
        password: 'AnotherPassword123',
      },
    });
    assert.equal(dup.status, 409);
  });

  it('validates signup input cleanly', async () => {
    const bad = await api('POST', '/api/auth/signup', {
      body: { name: 'A', email: 'not-an-email', password: 'short' },
    });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, 'Invalid signup data');
  });

  it('logs in with valid credentials, rejects wrong password, and revokes token on logout', async () => {
    const signup = await api('POST', '/api/auth/signup', {
      body: {
        name: 'Priya Verma',
        email: 'priya@example.com',
        password: 'MySecurePassword1',
      },
    });
    assert.equal(signup.status, 201);
    const firstToken = String(signup.body.token);
    const userId = String((signup.body.user as { id: string }).id);

    // Wrong password -> 401
    const wrongPass = await api('POST', '/api/auth/login', {
      body: { email: 'priya@example.com', password: 'WrongPassword!' },
    });
    assert.equal(wrongPass.status, 401);

    // Unknown email -> 401 (generic message)
    const unknown = await api('POST', '/api/auth/login', {
      body: { email: 'nobody@example.com', password: 'MySecurePassword1' },
    });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.message, wrongPass.body.message);

    // Valid login returns same user.id and a fresh token
    const login = await api('POST', '/api/auth/login', {
      body: { email: 'PRIYA@example.com', password: 'MySecurePassword1' },
    });
    assert.equal(login.status, 200);
    const loginToken = String(login.body.token);
    assert.notEqual(loginToken, firstToken);
    assert.equal((login.body.user as { id: string }).id, userId);

    // Update profile via PATCH /api/me/profile
    const updatedProfile = await api('PATCH', '/api/me/profile', {
      token: loginToken,
      body: { diet: 'jain', allergens: ['peanut'], city: 'Mumbai', budget: 750 },
    });
    assert.equal(updatedProfile.status, 200);
    assert.equal(updatedProfile.body.diet, 'jain');
    assert.equal(updatedProfile.body.city, 'Mumbai');

    // Logout revokes loginToken
    const logout = await api('POST', '/api/auth/logout', { token: loginToken });
    assert.equal(logout.status, 200);

    const afterLogout = await api('GET', '/api/me', { token: loginToken });
    assert.equal(afterLogout.status, 401);

    // Logout without token -> 401
    const unauthLogout = await api('POST', '/api/auth/logout');
    assert.equal(unauthLogout.status, 401);
  });

  it('isolates carts and orders between two email/password users and preserves across re-login', async () => {
    const userA = await api('POST', '/api/auth/signup', {
      body: { name: 'User A', email: 'usera@example.com', password: 'PasswordA123' },
    });
    const userB = await api('POST', '/api/auth/signup', {
      body: { name: 'User B', email: 'userb@example.com', password: 'PasswordB123' },
    });
    const tokenA = String(userA.body.token);
    const tokenB = String(userB.body.token);

    // User A adds dish A; User B adds dish B
    await api('POST', '/api/cart/items', {
      token: tokenA,
      body: { dishId: vegDishA.id, quantity: 2 },
    });
    await api('POST', '/api/cart/items', {
      token: tokenB,
      body: { dishId: vegDishB.id, quantity: 1 },
    });

    const cartA = await api('GET', '/api/cart', { token: tokenA });
    const cartB = await api('GET', '/api/cart', { token: tokenB });
    assert.equal(cartA.body.restaurant_id, vegDishA.restaurant_id);
    assert.equal(cartB.body.restaurant_id, vegDishB.restaurant_id);
    assert.equal(cartA.body.item_count, 2);
    assert.equal(cartB.body.item_count, 1);

    // User A logs out and logs back in — cart persists under same user.id!
    await api('POST', '/api/auth/logout', { token: tokenA });
    const reloginA = await api('POST', '/api/auth/login', {
      body: { email: 'usera@example.com', password: 'PasswordA123' },
    });
    const newTokenA = String(reloginA.body.token);
    const cartAAgain = await api('GET', '/api/cart', { token: newTokenA });
    assert.equal(cartAAgain.body.item_count, 2);

    // User A places an order; User B cannot view or cancel it
    const prevA = await api('POST', '/api/orders/preview', { token: newTokenA });
    const placedA = await api('POST', '/api/orders', {
      token: newTokenA,
      body: { confirmationId: prevA.body.confirmation_id },
    });
    assert.equal(placedA.status, 201);
    const orderIdA = String(placedA.body.order_id);

    const trackByB = await api('GET', `/api/orders/${orderIdA}`, { token: tokenB });
    assert.equal(trackByB.status, 403);
    const cancelByB = await api('POST', `/api/orders/${orderIdA}/cancel`, {
      token: tokenB,
    });
    assert.equal(cancelByB.status, 403);

    // Verify /api/eval/token still works unchanged and stays ephemeral (not written to auth store)
    const evalRes = await api('POST', '/api/eval/token', {
      body: { profile: { diet: 'veg', allergens: [], city: 'Delhi', budget: 500 } },
    });
    assert.equal(evalRes.status, 201);
    const evalUserId = String((evalRes.body.user as { id: string }).id);
    const diskRaw = JSON.parse(fs.readFileSync(tempStorePath, 'utf-8')) as {
      users: Record<string, unknown>;
      credentials: Record<string, unknown>;
      tokens: Record<string, unknown>;
    };
    assert.equal(evalUserId in diskRaw.users, false);
  });

  it('persists users, bcrypt hashes, profiles, and tokens across backend restart', async () => {
    // 1. Create a new account
    const signup = await api('POST', '/api/auth/signup', {
      body: {
        name: 'Kabir Mehta',
        email: 'kabir.persist@example.com',
        password: 'PersistPassword99',
      },
    });
    assert.equal(signup.status, 201);
    const token = String(signup.body.token);
    const userId = String((signup.body.user as { id: string }).id);

    // 2. Save full profile preferences
    const saved = await api('PATCH', '/api/me/profile', {
      token,
      body: {
        city: 'Hyderabad',
        diet: 'eggetarian',
        allergens: ['peanut', 'dairy', 'sesame'],
        budget: 950,
      },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.profileCompleted, true);

    // Verify plain-text password and raw token are NEVER written to disk
    const fileContents = fs.readFileSync(tempStorePath, 'utf-8');
    assert.equal(fileContents.includes('PersistPassword99'), false);
    assert.equal(fileContents.includes(token), false);
    assert.match(fileContents, /\$2[ab]\$/); // bcrypt hash present

    // 3. Simulate full backend restart by reloading all Maps purely from disk
    reloadAuthStoreFromDisk();

    // 4. Existing token & saved profile MUST still work after restart
    const meAfterRestart = await api('GET', '/api/me', { token });
    assert.equal(meAfterRestart.status, 200);
    assert.equal(meAfterRestart.body.id, userId);
    assert.equal(meAfterRestart.body.name, 'Kabir Mehta');
    assert.equal(meAfterRestart.body.email, 'kabir.persist@example.com');
    assert.equal(meAfterRestart.body.city, 'Hyderabad');
    assert.equal(meAfterRestart.body.diet, 'eggetarian');
    assert.deepEqual(meAfterRestart.body.allergens, ['peanut', 'dairy', 'sesame']);
    assert.equal(meAfterRestart.body.budget, 950);
    assert.equal(meAfterRestart.body.profileCompleted, true);

    // 5. Logout & login after restart still succeeds with saved profile intact
    await api('POST', '/api/auth/logout', { token });
    reloadAuthStoreFromDisk();
    const revokedCheck = await api('GET', '/api/me', { token });
    assert.equal(revokedCheck.status, 401);

    const loginAfterRestart = await api('POST', '/api/auth/login', {
      body: { email: 'kabir.persist@example.com', password: 'PersistPassword99' },
    });
    assert.equal(loginAfterRestart.status, 200);
    assert.equal((loginAfterRestart.body.user as { city: string }).city, 'Hyderabad');
    assert.equal((loginAfterRestart.body.user as { profileCompleted: boolean }).profileCompleted, true);

    // 6. Second user cannot read/modify the first user's data
    const second = await api('POST', '/api/auth/signup', {
      body: {
        name: 'Meera Nair',
        email: 'meera.second@example.com',
        password: 'SecondPassword99',
      },
    });
    const secondToken = String(second.body.token);
    const secondMe = await api('GET', '/api/me', { token: secondToken });
    assert.notEqual(secondMe.body.id, userId);
    assert.equal(secondMe.body.email, 'meera.second@example.com');
  });
});
