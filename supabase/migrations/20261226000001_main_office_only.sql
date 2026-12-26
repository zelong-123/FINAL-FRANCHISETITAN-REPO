-- Orientation & Tasting and Crew training are held at the Main Office only. The "Virtual" venue and the
-- "Online" orientation choice are gone; records that carry them now say Main Office.
update public."activity_schedules" set "venue" = 'Main Office (In-person)', "meeting_link" = null where "venue" = 'Virtual';
update public."schedule_sessions" set "venue" = 'Main Office (In-person)', "meeting_link" = null where "venue" = 'Virtual';
update public."franchise_inquiries" set "orientation_preference" = 'office' where "orientation_preference" = 'online';
