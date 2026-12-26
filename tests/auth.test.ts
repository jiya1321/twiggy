import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app';

let server: http.Server;
let baseUrl: string;

interface TokenPayload {
  token: string;
  tokenType: string;
  user: {
    id: string;
    diet: string;
    allergens: string[];
    city: string;
    budget: number;
    createdAt: string;
  };
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to obtain server port');
      }
      baseUrl = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

async function issueToken(profile: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile }),
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

describe('M1: Auth & User Profile Management', () => {
  it('generates a unique user ID and secure bearer token for a valid profile', async () => {
    const { status, body } = await issueToken({
      diet: 'veg',
      allergens: [],
      city: 'Mumbai',
      budget: 500,
    });

    assert.equal(status, 201);
    const data = body as unknown as TokenPayload;

    assert.equal(data.tokenType, 'Bearer');
    assert.match(data.token, /^[0-9a-f]{64}$/);
    assert.match(
      data.user.id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    assert.equal(data.user.diet, 'veg');
    assert.deepEqual(data.user.allergens, []);
    assert.equal(data.user.city, 'Mumbai');
    assert.equal(data.user.budget, 500);
    assert.ok(!Number.isNaN(Date.parse(data.user.createdAt)));
  });

  it('rejects missing Authorization header on GET /api/me with HTTP 401', async () => {
    const res = await fetch(`${baseUrl}/api/me`);
    const body = (await res.json()) as Record<string, unknown>;

    assert.equal(res.status, 401);
    assert.equal(body.error, 'Unauthorized');
    assert.match(String(body.message), /Missing Authorization header/i);
  });

  it('rejects malformed Authorization header on GET /api/me with HTTP 401', async () => {
    const basicRes = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: 'Basic abc123' },
    });
    assert.equal(basicRes.status, 401);

    const emptyBearerRes = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: 'Bearer   ' },
    });
    assert.equal(emptyBearerRes.status, 401);
  });

  it('rejects an invalid bearer token on GET /api/me with HTTP 401', async () => {
    const res = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: 'Bearer not-a-real-token' },
    });
    const body = (await res.json()) as Record<string, unknown>;

    assert.equal(res.status, 401);
    assert.equal(body.error, 'Unauthorized');
    assert.match(String(body.message), /Invalid or unrecognized/i);
  });

  it('gives two users distinct tokens and IDs and isolates their profiles', async () => {
    const first = await issueToken({
      diet: 'jain',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 350,
    });
    const second = await issueToken({
      diet: 'nonveg',
      allergens: ['shellfish', 'dairy'],
      city: 'Chennai',
      budget: 800,
    });

    assert.equal(first.status, 201);
    assert.equal(second.status, 201);

    const userA = first.body as unknown as TokenPayload;
    const userB = second.body as unknown as TokenPayload;

    assert.notEqual(userA.token, userB.token);
    assert.notEqual(userA.user.id, userB.user.id);

    const meARes = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: `Bearer ${userA.token}` },
    });
    const meA = await meARes.json();
    assert.equal(meARes.status, 200);
    assert.deepEqual(meA, userA.user);

    const meBRes = await fetch(`${baseUrl}/api/me`, {
      headers: { Authorization: `Bearer ${userB.token}` },
    });
    const meB = await meBRes.json();
    assert.equal(meBRes.status, 200);
    assert.deepEqual(meB, userB.user);
  });

  it('validates incoming profile data and returns clear HTTP 400 errors', async () => {
    const missingProfileRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(missingProfileRes.status, 400);

    const invalid = await issueToken({
      diet: 'keto',
      allergens: ['peanut', ''],
      city: '   ',
      budget: -100,
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error, 'Invalid profile');
    assert.ok(Array.isArray(invalid.body.details));
    assert.equal((invalid.body.details as string[]).length, 4);

    const badJsonRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid json',
    });
    assert.equal(badJsonRes.status, 400);
  });

  it('accepts all four supported diet values and trims/deduplicates allergens', async () => {
    for (const diet of ['veg', 'jain', 'eggetarian', 'nonveg']) {
      const { status, body } = await issueToken({
        diet,
        allergens: [' gluten ', 'gluten', 'dairy'],
        city: '  Pune  ',
        budget: 450,
      });

      assert.equal(status, 201);
      const data = body as unknown as TokenPayload;
      assert.equal(data.user.diet, diet);
      assert.deepEqual(data.user.allergens, ['gluten', 'dairy']);
      assert.equal(data.user.city, 'Pune');
    }
  });

  it('keeps existing dataset APIs working unchanged', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const health = (await healthRes.json()) as {
      status: string;
      dataset: { is_valid: boolean; total_restaurants: number; total_dishes: number };
    };
    assert.equal(healthRes.status, 200);
    assert.equal(health.status, 'ok');
    assert.equal(health.dataset.is_valid, true);
    assert.equal(health.dataset.total_restaurants, 120);
    assert.equal(health.dataset.total_dishes, 3000);

    const rRes = await fetch(`${baseUrl}/api/restaurants/R001`);
    assert.equal(rRes.status, 200);

    const mRes = await fetch(`${baseUrl}/api/restaurants/R001/menu`);
    const menu = (await mRes.json()) as { count: number };
    assert.equal(mRes.status, 200);
    assert.equal(menu.count, 25);

    const dRes = await fetch(`${baseUrl}/api/dishes/D0001`);
    assert.equal(dRes.status, 200);
  });
});
