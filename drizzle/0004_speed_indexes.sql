CREATE INDEX "bookings_member_day" ON "bookings" USING btree ("member_id","day");--> statement-breakpoint
CREATE INDEX "payments_member" ON "payments" USING btree ("member_id");