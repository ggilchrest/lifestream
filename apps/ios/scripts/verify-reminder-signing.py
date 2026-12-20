"""Check the notification capability of one signed device artifact; emit no identity, profile or token."""
import argparse
import datetime
import plistlib
import subprocess
from pathlib import Path

def run(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout

def verify(app, deployment, background):
    run("codesign", "--verify", "--deep", "--strict", app)
    signed = plistlib.loads(run("codesign", "-d", "--entitlements", "-", "--xml", app))
    provision = plistlib.loads(run("security", "cms", "-D", "-i", app / "embedded.mobileprovision"))
    info = plistlib.loads((app / "Info.plist").read_bytes())
    expected = {"sandbox": "development", "production": "production", "default": None}[deployment]
    if not provision["CreationDate"] <= datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None) < provision["ExpirationDate"]:
        raise ValueError("inactive profile")
    if signed.get("aps-environment") != expected or provision["Entitlements"].get("aps-environment") != expected:
        raise ValueError("app/profile notification environment mismatch")
    if (info.get("LifestreamReminderAPNSEnvironment") or None) != (deployment if expected else None):
        raise ValueError("runtime notification environment mismatch")
    bundle = "org.lifestream.assistant"
    app_id = signed.get("application-identifier")
    if info.get("CFBundleIdentifier") != bundle or app_id not in [prefix+"."+bundle for prefix in provision["ApplicationIdentifierPrefix"]]:
        raise ValueError("bundle topic mismatch")
    if expected and provision["Entitlements"].get("application-identifier") != app_id:
        raise ValueError("push requires the explicit provisioned App ID")
    if background and (not expected or "remote-notification" not in info.get("UIBackgroundModes", [])):
        raise ValueError("missing remote-notification background mode")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", type=Path)
    parser.add_argument("deployment", choices=["default","sandbox","production"])
    parser.add_argument("--background", action="store_true")
    args = parser.parse_args()
    try:
        verify(args.app, args.deployment, args.background)
    except (OSError, KeyError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, "Reminder signing gate failed: " + (str(error) if isinstance(error, ValueError) else "signed artifact metadata unavailable") + "\n")
    print("Signed reminder capability gate passed (" + args.deployment + ").")
