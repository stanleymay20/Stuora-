"""Which addresses the staging backup accepts. No network, no database, invented passwords."""
import importlib.util
import pathlib
import unittest

path = pathlib.Path(__file__).resolve().parent.parent / "scripts/backup/staging-connection.py"
spec = importlib.util.spec_from_file_location("staging_connection", path)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
REF = "uptjcspizukpjcoayhtn"
POOL = "aws-0-eu-central-1.pooler.supabase.com"
SECRET = "S3cret-marker"


def url(user="postgres." + REF, password=SECRET, host=POOL, port=":5432", db="/postgres", query="", scheme="postgresql"):
    return f"{scheme}://{user}:{password}@{host}{port}{db}{query}"


class Address(unittest.TestCase):
    def test_accepts_only_staging(self):
        good = mod.check(url())
        self.assertEqual((good["host"], good["port"], good["user"], good["dbname"], good["sslmode"]), (POOL, "5432", "postgres." + REF, "postgres", "require"))
        self.assertEqual(mod.check(url(user="postgres", host=f"db.{REF}.supabase.co"))["user"], "postgres")
        self.assertEqual(mod.check(url(host="aws-1-eu-central-1.pooler.supabase.com", scheme="postgres"))["port"], "5432")
        self.assertEqual(mod.check(url(password="a%40b%2Fc%23d%3A"))["password"], "a@b/c#d:")
        self.assertEqual(mod.check(url(query="?sslmode=verify-full"))["sslmode"], "verify-full")

    def test_refuses_everything_else_without_showing_the_password(self):
        other = "abcdefghijklmnopqrst"
        bad = {
            "other project in the pooler": url(user="postgres." + other),
            "staging only in the password": url(user="postgres." + other, password=REF + SECRET),
            "staging only in the database": url(user="postgres." + other, db="/" + REF),
            "staging only in a setting": url(user="postgres." + other, query=f"?application_name={REF}"),
            "other role": url(user="supabase_admin." + REF),
            "longer reference": url(user="postgres." + REF + "x"),
            "plain role at the pooler": url(user="postgres"),
            "pooler role at the database": url(host=f"db.{REF}.supabase.co"),
            "other host": url(host="example.org"),
            "look-alike suffix": url(host=POOL + ".example.org"),
            "look-alike prefix": url(host="x" + POOL),
            "other region": url(host="aws-0-us-east-1.pooler.supabase.com"),
            "other database host": url(user="postgres", host=f"db.{other}.supabase.co"),
            "two hosts": url(host=f"example.org:5432,{POOL}"),
            "two hosts, second foreign": url(host=f"{POOL}:5432,example.org"),
            "local socket": f"postgresql:///postgres?host=/tmp&user=postgres.{REF}",
            "transaction pooler": url(port=":6543"), "no port": url(port=""), "empty port": url(port=":"), "bad port": url(port=":54x2"),
            "other database": url(db="/template1"), "no database": url(db=""), "deeper path": url(db="/postgres/x"),
            "host override": url(query="?host=example.org"), "address override": url(query="?hostaddr=192.0.2.1"), "port override": url(query="?port=6543"),
            "user override": url(query=f"?user=postgres.{other}"), "service override": url(query="?service=x"), "options": url(query="?options=-c%20x%3D1"),
            "no encryption": url(query="?sslmode=disable"), "opportunistic encryption": url(query="?sslmode=prefer"),
            "setting twice": url(query="?sslmode=require&sslmode=disable"), "second setting": url(query="?sslmode=require&host=example.org"), "broken setting": url(query="?sslmode"),
            "no password": url(password=""), "placeholder": url(password="[YOUR-PASSWORD]"), "line break in the password": url(password=SECRET + "%0Ahost=example.org"),
            "line break": url() + "\nhost=example.org", "space": url(password=SECRET + " x"), "raw at sign": url(password=SECRET + "@x"), "raw hash": url(password=SECRET + "#x"),
            "key-value form": f"host={POOL} user=postgres.{REF} password={SECRET}", "other scheme": url(scheme="https"), "nothing": "", "only spaces": "  ",
        }
        for label, text in bad.items():
            with self.subTest(label), self.assertRaises(ValueError) as caught:
                mod.check(text)
            self.assertNotIn(SECRET, str(getattr(caught, "exception", "")))


if __name__ == "__main__":
    unittest.main()
