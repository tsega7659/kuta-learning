import { Router } from "express";
import {
    getAllCourses,
    getCourseById,
    createCourse,
    updateCourse,
    deleteCourse,
} from "./controllers.js";
import { authenticateToken } from "../../middlewares/authenticateToken.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { optionalAuth } from "../../middlewares/optionalAuth.js";
import chapterRoutes from "../chapters/routes.js";

const router = Router();

router.get("/", optionalAuth, getAllCourses);
router.get("/:id", optionalAuth, getCourseById);

router.post("/", authenticateToken, requireRole(["CONTENT_MANAGER"]), createCourse);
router.put("/:id", authenticateToken, requireRole(["CONTENT_MANAGER"]), updateCourse);
router.delete("/:id", authenticateToken, requireRole(["CONTENT_MANAGER"]), deleteCourse);

router.use("/:courseId/chapters", chapterRoutes);

export default router;
