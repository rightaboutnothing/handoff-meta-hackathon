// Admin PIN, role and window geometry persistence. Everything lives as
// plain files under %LOCALAPPDATA%\Handoff (Program.DataRoot), never in
// the repo. The PIN is stored as salt:hash hex (SHA-256), never plain text.
using System;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;

internal static class AdminPin
{
    public static string PinPath(string dataRoot)
    {
        return Path.Combine(dataRoot, "admin.pin");
    }

    public static bool HasPin(string dataRoot)
    {
        try
        {
            return File.Exists(PinPath(dataRoot));
        }
        catch
        {
            return false;
        }
    }

    public static void SetPin(string dataRoot, string pin)
    {
        byte[] salt = new byte[16];
        using (RandomNumberGenerator rng = RandomNumberGenerator.Create())
        {
            rng.GetBytes(salt);
        }
        byte[] hash = Hash(salt, pin);
        Directory.CreateDirectory(dataRoot);
        File.WriteAllText(PinPath(dataRoot), ToHex(salt) + ":" + ToHex(hash));
    }

    public static bool Verify(string dataRoot, string pin)
    {
        try
        {
            string[] parts = File.ReadAllText(PinPath(dataRoot)).Split(':');
            if (parts.Length != 2)
            {
                return false;
            }
            byte[] salt = FromHex(parts[0]);
            byte[] expect = FromHex(parts[1]);
            if (salt == null || expect == null || salt.Length != 16 || expect.Length != 32)
            {
                return false;
            }
            byte[] actual = Hash(salt, pin ?? "");
            int diff = 0;
            for (int i = 0; i < expect.Length; i++)
            {
                diff |= expect[i] ^ actual[i];
            }
            return diff == 0;
        }
        catch
        {
            return false;
        }
    }

    private static byte[] Hash(byte[] salt, string pin)
    {
        byte[] body = Encoding.UTF8.GetBytes(Convert.ToBase64String(salt) + "|" + pin);
        using (SHA256 sha = SHA256.Create())
        {
            return sha.ComputeHash(body);
        }
    }

    private static string ToHex(byte[] data)
    {
        StringBuilder sb = new StringBuilder(data.Length * 2);
        foreach (byte b in data)
        {
            sb.Append(b.ToString("x2"));
        }
        return sb.ToString();
    }

    private static byte[] FromHex(string hex)
    {
        try
        {
            if (hex == null || hex.Length % 2 != 0)
            {
                return null;
            }
            byte[] out_ = new byte[hex.Length / 2];
            for (int i = 0; i < out_.Length; i++)
            {
                out_[i] = Convert.ToByte(hex.Substring(i * 2, 2), 16);
            }
            return out_;
        }
        catch
        {
            return null;
        }
    }

    public static string LoadRole(string dataRoot)
    {
        try
        {
            return File.ReadAllText(Path.Combine(dataRoot, "role.txt")).Trim() == "admin"
                ? "admin" : "user";
        }
        catch
        {
            return "user";
        }
    }

    public static void SaveRole(string dataRoot, string role)
    {
        try
        {
            Directory.CreateDirectory(dataRoot);
            File.WriteAllText(Path.Combine(dataRoot, "role.txt"), role == "admin" ? "admin" : "user");
        }
        catch { }
    }

    // Window geometry: "x=..;y=..;w=..;h=..;max=1".
    public static bool TryLoadWindow(string dataRoot, out Rectangle rect, out bool max)
    {
        rect = Rectangle.Empty;
        max = false;
        try
        {
            string[] parts = File.ReadAllText(Path.Combine(dataRoot, "window.cfg")).Split(';');
            int x = 0, y = 0, w = 0, h = 0;
            foreach (string p in parts)
            {
                string[] kv = p.Split('=');
                if (kv.Length != 2)
                {
                    continue;
                }
                if (kv[0] == "x") x = int.Parse(kv[1]);
                else if (kv[0] == "y") y = int.Parse(kv[1]);
                else if (kv[0] == "w") w = int.Parse(kv[1]);
                else if (kv[0] == "h") h = int.Parse(kv[1]);
                else if (kv[0] == "max") max = kv[1] == "1";
            }
            if (w < 400 || h < 300 || w > 8000 || h > 8000)
            {
                return false;
            }
            rect = new Rectangle(x, y, w, h);
            return true;
        }
        catch
        {
            return false;
        }
    }

    public static void SaveWindow(string dataRoot, Rectangle rect, bool max)
    {
        try
        {
            Directory.CreateDirectory(dataRoot);
            File.WriteAllText(Path.Combine(dataRoot, "window.cfg"),
                "x=" + rect.X + ";y=" + rect.Y + ";w=" + rect.Width + ";h=" + rect.Height +
                ";max=" + (max ? "1" : "0"));
        }
        catch { }
    }

    public static bool OnScreen(Rectangle rect)
    {
        try
        {
            Rectangle probe = new Rectangle(rect.X, rect.Y,
                Math.Min(rect.Width, 200), Math.Min(rect.Height, 200));
            foreach (Screen s in Screen.AllScreens)
            {
                if (s.WorkingArea.IntersectsWith(probe))
                {
                    return true;
                }
            }
            return false;
        }
        catch
        {
            return false;
        }
    }

    // Exercises the store in a throwaway folder: set, verify, wrong PIN
    // fails, and the file holds a salt:hash, never the PIN.
    internal static bool SelfCheck(string dir)
    {
        try
        {
            Directory.CreateDirectory(dir);
            const string pin = "s3lf-t3st-pin";
            SetPin(dir, pin);
            string raw = File.ReadAllText(PinPath(dir));
            bool hashed = !raw.Contains(pin) && raw.Length == 16 * 2 + 1 + 32 * 2;
            bool ok = hashed && Verify(dir, pin) && !Verify(dir, "wrong") && HasPin(dir);
            try
            {
                Directory.Delete(dir, true);
            }
            catch { }
            return ok;
        }
        catch
        {
            return false;
        }
    }
}
