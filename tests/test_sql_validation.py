"""Tests for SQL validation in the NLQ service."""

import pytest
from services.nlq_service import _validate_sql, _strip_sql_comments_and_strings, SQLValidationError


class TestSQLValidation:
    """Tests for _validate_sql."""

    def test_valid_select(self):
        _validate_sql("SELECT * FROM my_table LIMIT 10")

    def test_valid_select_with_where(self):
        _validate_sql('SELECT col1, col2 FROM "db"."table" WHERE col1 > 5')

    def test_valid_cte(self):
        _validate_sql("WITH cte AS (SELECT * FROM t) SELECT * FROM cte")

    def test_valid_aggregation(self):
        _validate_sql("SELECT marketplace, AVG(price) as avg_price FROM t GROUP BY marketplace")

    def test_reject_insert(self):
        with pytest.raises(SQLValidationError, match="INSERT"):
            _validate_sql("INSERT INTO t VALUES (1, 2)")

    def test_reject_update(self):
        with pytest.raises(SQLValidationError, match="UPDATE"):
            _validate_sql("UPDATE t SET col = 1")

    def test_reject_delete(self):
        with pytest.raises(SQLValidationError, match="DELETE"):
            _validate_sql("DELETE FROM t WHERE id = 1")

    def test_reject_drop(self):
        with pytest.raises(SQLValidationError, match="DROP"):
            _validate_sql("DROP TABLE t")

    def test_reject_create(self):
        with pytest.raises(SQLValidationError, match="CREATE"):
            _validate_sql("CREATE TABLE t (id INT)")

    def test_reject_alter(self):
        with pytest.raises(SQLValidationError, match="ALTER"):
            _validate_sql("ALTER TABLE t ADD COLUMN x INT")

    def test_reject_truncate(self):
        with pytest.raises(SQLValidationError, match="TRUNCATE"):
            _validate_sql("TRUNCATE TABLE t")

    def test_reject_grant(self):
        with pytest.raises(SQLValidationError, match="GRANT"):
            _validate_sql("GRANT SELECT ON t TO user")

    def test_reject_empty(self):
        with pytest.raises(SQLValidationError, match="Empty"):
            _validate_sql("")

    def test_reject_non_select(self):
        with pytest.raises(SQLValidationError, match="must start with SELECT"):
            _validate_sql("SHOW TABLES")

    def test_reject_multiple_statements(self):
        with pytest.raises(SQLValidationError):
            _validate_sql("SELECT 1; DROP TABLE t")

    def test_reject_multiple_statements_without_ddl(self):
        with pytest.raises(SQLValidationError, match="multiple statements"):
            _validate_sql("SELECT 1; SELECT 2")

    def test_reject_drop_in_comment_bypass(self):
        """Ensure DROP hidden in a comment is stripped and the remaining SQL is validated."""
        # The comment is stripped, remaining SQL is "SELECT 1  FROM t"
        _validate_sql("SELECT 1 /* DROP TABLE t */ FROM t")

    def test_reject_drop_after_comment(self):
        with pytest.raises(SQLValidationError):
            _validate_sql("SELECT 1; /* safe */ DROP TABLE t")

    def test_allow_trailing_semicolon(self):
        _validate_sql("SELECT * FROM t;")

    def test_reject_injection_via_string_literal(self):
        """Keywords inside string literals should be stripped, not cause false positives."""
        _validate_sql("SELECT * FROM t WHERE name = 'DROP TABLE'")


class TestStripCommentsAndStrings:
    """Tests for _strip_sql_comments_and_strings."""

    def test_strip_single_line_comment(self):
        result = _strip_sql_comments_and_strings("SELECT 1 -- this is a comment\nFROM t")
        assert "comment" not in result
        assert "SELECT 1" in result

    def test_strip_block_comment(self):
        result = _strip_sql_comments_and_strings("SELECT /* dangerous */ * FROM t")
        assert "dangerous" not in result
        assert "SELECT" in result

    def test_strip_string_literal(self):
        result = _strip_sql_comments_and_strings("SELECT * FROM t WHERE x = 'DROP TABLE'")
        assert "DROP TABLE" not in result

    def test_handle_escaped_quotes(self):
        result = _strip_sql_comments_and_strings("SELECT * FROM t WHERE x = 'it''s fine'")
        assert "it" not in result  # String content stripped

    def test_preserve_structure(self):
        sql = "SELECT col1, col2 FROM my_table WHERE id > 5"
        result = _strip_sql_comments_and_strings(sql)
        assert result == sql  # No comments or strings, should be unchanged
