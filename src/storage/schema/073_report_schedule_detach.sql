CREATE FUNCTION stop_report_schedule_on_project_detach() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.project_id IS NOT NULL AND NEW.project_id IS NULL THEN
    NEW.enabled := FALSE;
    NEW.last_status := 'project_removed';
    NEW.last_error := NULL;
    NEW.updated_at := NOW();
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER report_schedule_stop_on_project_detach
BEFORE UPDATE OF project_id ON report_schedule
FOR EACH ROW EXECUTE FUNCTION stop_report_schedule_on_project_detach();
