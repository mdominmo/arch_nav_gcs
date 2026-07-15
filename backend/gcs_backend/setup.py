from setuptools import find_packages, setup

package_name = "gcs_backend"

setup(
    name=package_name,
    version="0.0.1",
    packages=find_packages(exclude=["test"]),
    data_files=[
        ("share/ament_index/resource_index/packages", ["resource/" + package_name]),
        ("share/" + package_name, ["package.xml"]),
    ],
    install_requires=[
        "setuptools",
        "fastapi>=0.110",
        "uvicorn[standard]>=0.27",
        "pydantic>=2",
        "scipy",
        "ortools>=9.9",
        "websockets>=12",
    ],
    zip_safe=True,
    maintainer="Manuel Dominguez Montero",
    maintainer_email="mandominguez97@gmail.com",
    description=(
        "arch_nav_gcs backend: Planner, Dispatcher and Coordinator "
        "(REST/WebSocket API) for the ground control station."
    ),
    license="Apache-2.0",
    tests_require=["pytest"],
    entry_points={
        "console_scripts": [
            "gcs_backend = gcs_backend.main:main",
        ],
    },
)
