import { ReviewService } from "../services/review.service";
import { respond } from "../utils/respond";

export class ReviewController {
  static createReview = respond((req) => ReviewService.createReview(req.body, req.user!), 201);
  static getPending = respond(() => ReviewService.getPending());
  static moderateReview = respond((req) => ReviewService.moderateReview(req.params.id, req.body.approve, req.user!));
}
