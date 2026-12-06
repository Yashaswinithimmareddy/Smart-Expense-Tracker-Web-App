import { Router } from "express";
import { prisma } from "../prisma";
import { AuthedRequest } from "../middleware/auth";

const router = Router();

router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const list = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    res.json(list);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/read", async (req: AuthedRequest, res, next) => {
  try {
    const updated = await prisma.notification.updateMany({
      where: { id: req.params.id, userId: req.user!.id },
      data: { read: true },
    });
    if (updated.count === 0) return res.status(404).json({ error: "Notification not found" });
    res.json({ read: true });
  } catch (err) {
    next(err);
  }
});

export default router;
