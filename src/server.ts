import "dotenv/config";
import Fastify from "fastify";
import { z } from "zod";
import errorHandler from "./enters/middlewares/errorHandler";
import responseFormatter from "./enters/middlewares/responseFormatter";
import requestLogger from "./enters/middlewares/requestLogger";
// import { registerHealthRoutes } from "./enters/routers/health.routes";
import { registerShopRoutes } from "./enters/routers/shop.routes";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  JWT_SECRET: z.string().min(8).default("dev-secret-change-in-prod")
});

export type RuntimeEnv = z.infer<typeof envSchema>;

export function loadRuntimeEnv(): RuntimeEnv {
  return envSchema.parse(process.env);
}

export async function buildApp(options: { logger?: boolean; runtimeEnv: RuntimeEnv }) {
  const app = Fastify({ logger: options.logger ?? true });

  await app.register(errorHandler);
  await app.register(responseFormatter);
  await app.register(requestLogger);

  // await registerHealthRoutes(app);
  await registerShopRoutes(app);

  return app;
}


const runtimeEnv = loadRuntimeEnv();
const app = await buildApp({
  logger: runtimeEnv.NODE_ENV !== "test",
  runtimeEnv
});

await app.listen({ port: runtimeEnv.PORT, host: "0.0.0.0" });
