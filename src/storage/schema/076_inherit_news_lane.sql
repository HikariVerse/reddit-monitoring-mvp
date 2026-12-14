-- NULL follows the channel default. Preserve existing explicit choices.
ALTER TABLE feed_user_preference
  ALTER COLUMN include_news_lane DROP NOT NULL,
  ALTER COLUMN include_news_lane DROP DEFAULT;
