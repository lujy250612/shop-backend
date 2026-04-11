import fp from "fastify-plugin";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { AppError } from "../../libs/errors";

const errorHandlerPlugin: FastifyPluginAsync = async (app) => {
  app.setErrorHandler((error, request: FastifyRequest, reply) => {
    const user = {};

    if (error instanceof AppError) {
      reply.status(error.statusCode).send({
        code: error.statusCode,
        data: null,
        msg: error.message || error.code,
        other: process.env.NODE_ENV === "production" ? {} : { details: error.details },
        user
      });
      return;
    }

    const validation = (error as { validation?: unknown }).validation;
    if (validation) {
      reply.status(400).send({
        code: 400,
        data: null,
        msg: "INVALID_BODY",
        other: { issues: validation },
        user
      });
      return;
    }

    request.log.error(error);
    reply.status(500).send({
      code: 500,
      data: null,
      msg: "INTERNAL_SERVER_ERROR",
      other: process.env.NODE_ENV === "production" ? {} : { message: (error as Error).message },
      user
    });
  });
};

export default fp(errorHandlerPlugin, {
  name: "error-handler"
});
