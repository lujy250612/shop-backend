import type { FastifyInstance } from "fastify";
import { getPrismaClient } from "../../db/prisma";

// ===== 路由的请求 / 响应类型定义（对外导出）=====

export interface HealthResponse {
  ok: boolean;
}

export interface HealthDbResponse {
  db: "ok" | "missing";
  message?: string;
}

export interface HealthDevTokenResponse {
  token: string;
}

export interface GoodsItem {
  id: string;
  name: string;
  priceCent: number;
  createdAt: string;
}

export interface HealthGoodsListResponse {
  items: GoodsItem[];
  message?: string;
}

export async function registerHealthRoutes(app: FastifyInstance) {
  app.get("/health", async () => {
    return { ok: true };
  });

  // 公开：列出商品（无数据时为空数组）
  app.get("/health/goods", async () => {
    if (!process.env.DATABASE_URL) {
      return {
        items: [] as GoodsItem[],
        message:
          "缺少 DATABASE_URL；配置后在项目根目录执行 prisma migrate deploy，再访问本接口即可查询 Goods 表"
      };
    }
    const prisma = getPrismaClient();
    const rows = await prisma.goods.findMany({
      orderBy: { createdAt: "desc" },
      take: 50
    });
    return {
      items: rows.map((g: { id: string; name: string; priceCent: number; createdAt: Date }) => ({
        id: g.id,
        name: g.name,
        priceCent: g.priceCent,
        createdAt: g.createdAt.toISOString()
      }))
    };
  });

  // 需要认证 + 需要 DATABASE_URL：探活并确认能访问 Goods 表
  app.get(
    "/health/db",
    {
      preHandler: app.auth()
    },
    async () => {
      if (!process.env.DATABASE_URL) {
        return {
          db: "missing" as const,
          message:
            "缺少 DATABASE_URL；请在项目根目录放置 .env，或设置 PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD"
        };
      }
      const prisma = getPrismaClient();
      await prisma.goods.findFirst();
      return { db: "ok" as const };
    }
  );

  // 需要认证：插入一条示例商品（幂等可多次点）
  app.post(
    "/health/goods/demo",
    {
      preHandler: app.auth()
    },
    async () => {
      if (!process.env.DATABASE_URL) {
        return {
          ok: false as const,
          message: "缺少 DATABASE_URL"
        };
      }
      const prisma = getPrismaClient();
      const row = await prisma.goods.create({
        data: {
          name: `Demo 商品 ${new Date().toISOString()}`,
          priceCent: 9900
        }
      });
      return {
        ok: true as const,
        item: {
          id: row.id,
          name: row.name,
          priceCent: row.priceCent,
          createdAt: row.createdAt.toISOString()
        }
      };
    }
  );

  // 仅用于本地联调：快速拿一个 token 测试 auth
  app.get("/health/dev-token", async () => {
    const token = app.jwt.sign({ sub: "dev-user", email: "dev@example.com" });
    return { token };
  });
}

// ===== 路由的请求 / 响应类型定义（对外导出，供测试和前端复用）=====

export type HealthApi = {
  method: "GET";
  path: "/health";
  response: HealthResponse;
};

export type HealthGoodsListApi = {
  method: "GET";
  path: "/health/goods";
  response: HealthGoodsListResponse;
};

export type HealthDbApi = {
  method: "GET";
  path: "/health/db";
  response: HealthDbResponse;
};

export type HealthDevTokenApi = {
  method: "GET";
  path: "/health/dev-token";
  response: HealthDevTokenResponse;
};

export type HealthGoodsDemoApi = {
  method: "POST";
  path: "/health/goods/demo";
  response: { ok: boolean; item?: GoodsItem; message?: string };
};
