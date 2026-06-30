import { Router, type IRouter } from "express";
import { authUserLimiter } from "../lib/rateLimiters";
import healthRouter from "./health";
import usersRouter from "./users";
import employeeLevelsRouter from "./employeeLevels";
import templatesRouter from "./templates";
import dashboardRouter from "./dashboard";
import tripsRouter from "./trips";
import categoriesRouter from "./categories";
import masterCategoriesRouter from "./masterCategories";
import advanceCashSubCategoriesRouter from "./advanceCashSubCategories";
import advancesRouter from "./advances";
import advanceCashRecordsRouter from "./advanceCashRecords";
import allowancesRouter from "./allowances";
import expensesRouter from "./expenses";
import analyticsRouter from "./analytics";
import aiRouter from "./ai";
import storageRouter from "./storage";
import attachmentsRouter from "./attachments";
import testsRouter from "./tests";
import notificationsRouter from "./notifications";
import adminRouter from "./admin";
import participantsRouter from "./participants";
import perDiemRouter from "./perDiem";
import liveRateRouter from "./liveRate";
import exchangeRatesRouter from "./exchangeRates";
import exportRouter from "./export";
import externalRouter from "./external";
import devRouter, { devLoginEnabled } from "./dev";

const router: IRouter = Router();

router.use(authUserLimiter);

router.use(healthRouter);
router.use(usersRouter);
router.use(employeeLevelsRouter);
router.use(templatesRouter);
router.use(dashboardRouter);
router.use(tripsRouter);
router.use(categoriesRouter);
router.use(masterCategoriesRouter);
router.use(advanceCashSubCategoriesRouter);
router.use(advancesRouter);
router.use(advanceCashRecordsRouter);
router.use(allowancesRouter);
router.use(expensesRouter);
router.use(analyticsRouter);
router.use(attachmentsRouter);
router.use(aiRouter);
router.use(storageRouter);
router.use(testsRouter);
router.use(notificationsRouter);
router.use(adminRouter);
router.use(participantsRouter);
router.use(perDiemRouter);
router.use(liveRateRouter);
router.use(exchangeRatesRouter);
router.use(exportRouter);
router.use(externalRouter);

// DEV-only one-click test login. Default-OFF gate (see devLoginEnabled): only
// mounts under an explicit development environment, never in deployments.
if (devLoginEnabled()) {
  router.use(devRouter);
}

export default router;
