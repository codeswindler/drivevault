import docsRouter, { docsEnabled } from "./docs";
import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import usersRouter from "./users";
import customersRouter from "./customers";
import vehiclesRouter from "./vehicles";
import loansRouter from "./loans";
import paymentsRouter from "./payments";
import meRouter from "./me";
import reportsRouter from "./reports";
import onboardingRouter from "./onboarding";
import gatewayRouter from "./gateway";

const router: IRouter = Router();

router.use(healthRouter);
if (docsEnabled()) router.use(docsRouter);
router.use(authRouter);
router.use(usersRouter);
router.use(customersRouter);
router.use(vehiclesRouter);
router.use(loansRouter);
router.use(paymentsRouter);
router.use(meRouter);
router.use(reportsRouter);
router.use(onboardingRouter);
router.use(gatewayRouter);

router.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

export default router;
