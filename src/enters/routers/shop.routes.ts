import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getPrismaClient } from "../../db/prisma";

const createShopBodySchema = z.object({
  name: z.string().trim().min(1, "name 不能为空").max(200)
});

/** 最小 demo：GET 列表（读）、POST 创建（写） */
export async function registerShopRoutes(app: FastifyInstance) {
  app.get("/api/shops", async () => {
    if (!process.env.DATABASE_URL) {
      return {
        shops: [] as { id: string; name: string; createdAt: string }[],
        message: "缺少 DATABASE_URL，无法查询 Shop 表"
      };
    }
    const prisma = getPrismaClient();
    const rows = await prisma.shop.findMany({
      orderBy: { createdAt: "desc" },
      take: 100
    });
    return {
      shops: rows.map((s: { id: string; name: string; createdAt: Date }) => ({
        id: s.id,
        name: s.name,
        createdAt: s.createdAt.toISOString()
      }))
    };
  });

  app.post("/api/shops", async (request, reply) => {
    const parsed = createShopBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: "请求体不合法",
        issues: parsed.error.flatten()
      });
    }
    if (!process.env.DATABASE_URL) {
      return reply.status(503).send({ message: "缺少 DATABASE_URL" });
    }
    const prisma = getPrismaClient();
    const shop = await prisma.shop.create({
      data: { name: parsed.data.name }
    });
    return {
      shop: {
        id: shop.id,
        name: shop.name,
        createdAt: shop.createdAt.toISOString()
      }
    };
  });
}
